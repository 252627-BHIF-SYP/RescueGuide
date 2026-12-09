import { CommonModule } from '@angular/common';
import { Component, computed, ElementRef, HostListener, inject, OnDestroy, OnInit, signal, ViewChild } from '@angular/core';
import { catchError, forkJoin, map, Observable, of, Subject, Subscription } from 'rxjs';
import { MatButtonModule } from '@angular/material/button';
import { MatIconModule } from '@angular/material/icon';
import { MatTooltipModule } from '@angular/material/tooltip';
import { AuthService } from '../services/auth.service';
import { DashboardEmergency, DashboardService } from '../services/dashboard.service';
import { EmergencyProtocol, EmergencyService } from '../services/emergency.service';
import { PdfExportService, PdfExportMetadata } from '../services/pdf-export.service';
import { EmergencyChecklist } from '../emergency-checklist/emergency-checklist';
import { CdkTrapFocus } from '@angular/cdk/a11y';
import {
  computeOriginVars,
  ORIGIN_CLOSE_DURATION_MS,
  resolveTriggerElement,
} from '../utils/dialog-origin.util';

export type DashboardTab = 'active' | 'history';
export type ActiveAssignmentFilter = 'all' | 'mine' | 'unassigned';
export type ActiveDurationFilter = 'all' | 'under30m' | 'under2h' | 'over2h' | 'over24h';

@Component({
  selector: 'app-dashboard',
  standalone: true,
  imports: [
    CommonModule,
    MatButtonModule,
    MatIconModule,
    MatTooltipModule,
    CdkTrapFocus,
    EmergencyChecklist,
  ],
  templateUrl: './dashboard.html',
  styleUrl: './dashboard.scss',
})
export class Dashboard implements OnInit, OnDestroy {
  private readonly dashboardService = inject(DashboardService);
  private readonly emergencyService = inject(EmergencyService);
  private readonly pdfExportService = inject(PdfExportService);
  private readonly authService = inject(AuthService, { optional: true });
  readonly isArchivingProtocol = signal<boolean>(false);
  readonly archivingRowIds = signal<Set<number>>(new Set());
  readonly exportingPdfIds = signal<Set<number>>(new Set());
  readonly actionNotice = signal<{
    kind: 'info' | 'error';
    message: string;
    undoEmergency?: DashboardEmergency;
    retryAction?: () => void;
    retryLabel?: string;
  } | null>(null);

  private refreshInterval?: ReturnType<typeof setInterval>;
  private noticeTimer?: ReturnType<typeof setTimeout>;
  private noticeRemainingMs = 0;
  private noticeTimerStartedAt = 0;
  private saveSuccessTimer?: ReturnType<typeof setTimeout>;
  private emergenciesSub?: Subscription;
  private protocolLoadSub?: Subscription;
  private batchExportSub?: Subscription;
  private batchArchiveSub?: Subscription;
  private singlePdfSubs = new Map<number, Subscription>();
  private pendingDeactivate$?: Subject<boolean>;
  private pendingEditMode = false;
  private protocolRequestSeq = 0;

  readonly emergencies = signal<DashboardEmergency[]>([]);
  readonly loading = signal(true);
  readonly refreshing = signal(false);
  readonly error = signal('');
  readonly hasLoadedOnce = signal(false);
  readonly refreshError = signal('');
  readonly lastUpdatedAt = signal<Date | null>(null);
  readonly lastUpdatedLabel = computed(() => {
    const d = this.lastUpdatedAt();
    if (!d) return '';
    return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
  });
  readonly nowMs = signal<number>(Date.now());

  // Tabs, Suche, Filter & Paginierung
  readonly activeTab = signal<DashboardTab>('active');
  private hasUserSelectedTab = false;
  readonly activeSearchQuery = signal<string>('');
  readonly activeAssignmentFilter = signal<ActiveAssignmentFilter>('all');
  readonly activeDurationFilter = signal<ActiveDurationFilter>('all');
  readonly activePageSize = signal<number>(10);
  readonly activeCurrentPage = signal<number>(1);
  @ViewChild('activeSearchInput') activeSearchInput?: ElementRef<HTMLInputElement>;
  @ViewChild('tabActiveBtn') tabActiveBtn?: ElementRef<HTMLButtonElement>;
  @ViewChild('tabHistoryBtn') tabHistoryBtn?: ElementRef<HTMLButtonElement>;
  readonly searchQuery = signal<string>('');
  readonly dateFilter = signal<'all' | 'today' | '7d' | '30d'>('all');
  readonly typeFilter = signal<string>('all');
  readonly archiveFilter = signal<'active' | 'archived'>('active');
  readonly pageSize = signal<number>(10);
  readonly pageSizeOptions = [5, 10, 25, 50];
  readonly currentPage = signal<number>(1);
  @ViewChild('searchInput') searchInput?: ElementRef<HTMLInputElement>;

  // Multi-Select & Sammel-Aktionen (Issue 149)
  readonly selectedIds = signal<Set<number>>(new Set());
  readonly isBatchExporting = signal<boolean>(false);
  readonly isBatchArchiving = signal<boolean>(false);
  readonly batchExportError = signal<string>('');
  readonly selectedCount = computed(() => this.selectedIds().size);
  readonly hiddenSelectedCount = computed(() => {
    const ids = this.selectedIds();
    if (ids.size === 0) return 0;
    const visible = new Set<number>(this.pagedCompletedEmergencies().map((e) => e.id));
    let hidden = 0;
    for (const id of ids) {
      if (!visible.has(id)) hidden++;
    }
    return hidden;
  });
  readonly selectedArchivableEmergencies = computed(() =>
    this.emergencies().filter(
      (e) => this.selectedIds().has(e.id) && e.status === 'Completed' && !e.isArchived,
    ),
  );

  // Protokoll-Bearbeitung & Dialog (Issue 133 & 97)
  readonly selectedEmergency = signal<DashboardEmergency | null>(null);
  @ViewChild('discardKeepBtn') discardKeepBtn?: ElementRef<HTMLButtonElement>;
  readonly selectedProtocol = signal<EmergencyProtocol | null>(null);
  readonly loadingProtocol = signal<boolean>(false);
  readonly protocolLoadError = signal<string>('');
  readonly protocolActionError = signal<string>('');
  readonly showDiscardConfirm = signal<boolean>(false);
  readonly isEditingProtocol = signal<boolean>(false);
  readonly isSavingProtocol = signal<boolean>(false);
  readonly isModalBusy = computed(() => this.isSavingProtocol() || this.isArchivingProtocol());
  readonly saveSuccess = signal<boolean>(false);
  readonly hasUnsavedChanges = signal<boolean>(false);
  readonly isClosingProtocolModal = signal<boolean>(false);
  readonly protocolOriginStyle = signal<Record<string, string>>({});
  private initialProtocolSnapshot = '';
  private discardIntent: 'close' | 'cancel-edit' | 'navigate' = 'close';
  private lastProtocolTriggerEl: HTMLElement | null = null;
  private closeModalTimer?: ReturnType<typeof setTimeout>;

  readonly activeEmergencies = computed(() =>
    this.emergencies().filter((emergency) => emergency.status === 'Active' && !emergency.isArchived),
  );
  readonly unassignedActiveCount = computed(
    () => this.activeEmergencies().filter((e) => !e.handlerName?.trim()).length,
  );
  readonly mineActiveCount = computed(
    () => this.activeEmergencies().filter((e) => this.isOwnEmergency(e)).length,
  );
  readonly hasActiveTabFilters = computed(
    () =>
      this.activeSearchQuery().trim().length > 0 ||
      this.activeAssignmentFilter() !== 'all' ||
      this.activeDurationFilter() !== 'all',
  );

  readonly filteredActiveEmergencies = computed(() => {
    const query = this.activeSearchQuery().trim().toLowerCase();
    const assignment = this.activeAssignmentFilter();
    const duration = this.activeDurationFilter();

    return this.activeEmergencies().filter((e) => {
      if (assignment === 'unassigned' && e.handlerName?.trim()) return false;
      if (assignment === 'mine' && !this.isOwnEmergency(e)) return false;

      if (duration !== 'all') {
        const elapsed = this.getElapsedMinutes(e);
        if (elapsed === null) return false;
        if (duration === 'under30m' && elapsed >= 30) return false;
        if (duration === 'under2h' && elapsed >= 120) return false;
        if (duration === 'over2h' && elapsed < 120) return false;
        if (duration === 'over24h' && elapsed < 1440) return false;
      }

      if (query) {
        const tf = this.getTimeframe(e);
        const haystack = [
          this.getIncidentTypeLabel(e),
          this.getLocationLabel(e),
          e.handlerName?.trim() || 'Nicht zugewiesen',
          `#${e.id}`,
          String(e.id),
          tf.date,
          tf.primary,
          tf.secondary,
        ]
          .join(' ')
          .toLowerCase();
        if (!haystack.includes(query)) return false;
      }

      return true;
    });
  });

  readonly sortedActiveEmergencies = computed(() =>
    this.sortNewestFirst([...this.filteredActiveEmergencies()]),
  );
  readonly totalActiveFilteredCount = computed(() => this.sortedActiveEmergencies().length);
  readonly activeTotalPages = computed(() =>
    Math.max(1, Math.ceil(this.totalActiveFilteredCount() / this.activePageSize())),
  );
  readonly safeActiveCurrentPage = computed(() =>
    Math.min(Math.max(1, this.activeCurrentPage()), this.activeTotalPages()),
  );
  readonly pagedActiveEmergencies = computed(() => {
    const start = (this.safeActiveCurrentPage() - 1) * this.activePageSize();
    return this.sortedActiveEmergencies().slice(start, start + this.activePageSize());
  });
  readonly activePageRangeLabel = computed(() =>
    this.formatPageRange(
      this.totalActiveFilteredCount(),
      this.safeActiveCurrentPage(),
      this.activePageSize(),
    ),
  );

  readonly completedNonArchivedCount = computed(
    () =>
      this.emergencies().filter(
        (emergency) => emergency.status === 'Completed' && !emergency.isArchived,
      ).length,
  );
  readonly archivedCount = computed(
    () => this.emergencies().filter((emergency) => Boolean(emergency.isArchived)).length,
  );
  readonly allHistoryCount = computed(
    () =>
      this.emergencies().filter(
        (emergency) => emergency.status === 'Completed' || Boolean(emergency.isArchived),
      ).length,
  );
  readonly hasAnyHistoryOrArchived = computed(() =>
    this.emergencies().some(
      (emergency) => emergency.status === 'Completed' || Boolean(emergency.isArchived),
    ),
  );
  readonly completedEmergencies = computed(() => {
    if (this.archiveFilter() === 'archived') {
      return this.emergencies().filter((emergency) => Boolean(emergency.isArchived));
    }
    return this.emergencies().filter(
      (emergency) => emergency.status === 'Completed' && !emergency.isArchived,
    );
  });

  readonly availableEmergencyTypes = computed(() => {
    const types = new Set<string>();
    for (const emergency of this.completedEmergencies()) {
      types.add(this.getIncidentTypeLabel(emergency));
    }
    return Array.from(types).sort((a, b) => a.localeCompare(b, 'de'));
  });

  readonly hasActiveSubFilters = computed(
    () =>
      this.searchQuery().trim().length > 0 ||
      this.dateFilter() !== 'all' ||
      this.typeFilter() !== 'all',
  );

  readonly hasActiveFilters = computed(() => this.hasActiveSubFilters());

  readonly filteredCompletedEmergencies = computed(() => {
    const query = this.searchQuery().trim().toLowerCase();
    const dateRange = this.dateFilter();
    const type = this.typeFilter();
    const now = new Date(this.nowMs());
    const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
    const msPerDay = 86_400_000;

    return this.completedEmergencies().filter((emergency) => {
      if (dateRange !== 'all') {
        const started = new Date(emergency.startedAt);
        const startedMs = started.getTime();
        if (Number.isNaN(startedMs)) return false;

        if (dateRange === 'today') {
          if (startedMs < startOfToday) return false;
        } else if (dateRange === '7d') {
          if (startedMs < now.getTime() - 7 * msPerDay) return false;
        } else if (dateRange === '30d') {
          if (startedMs < now.getTime() - 30 * msPerDay) return false;
        }
      }

      if (type !== 'all' && this.availableEmergencyTypes().includes(type)) {
        if (this.getIncidentTypeLabel(emergency) !== type) return false;
      }

      if (query) {
        const tf = this.getTimeframe(emergency);
        const haystack = [
          this.getIncidentTypeLabel(emergency),
          this.getLocationLabel(emergency),
          emergency.handlerName?.trim() || 'Nicht zugewiesen',
          `#${emergency.id}`,
          String(emergency.id),
          tf.date,
          tf.range,
        ]
          .join(' ')
          .toLowerCase();
        if (!haystack.includes(query)) return false;
      }

      return true;
    });
  });

  readonly sortedCompletedEmergencies = computed(() =>
    this.sortNewestFirst([...this.filteredCompletedEmergencies()]),
  );

  private sortNewestFirst(items: DashboardEmergency[]): DashboardEmergency[] {
    return items.sort((a, b) => {
      const timeA = new Date(a.startedAt).getTime();
      const timeB = new Date(b.startedAt).getTime();
      const safeA = Number.isNaN(timeA) ? 0 : timeA;
      const safeB = Number.isNaN(timeB) ? 0 : timeB;
      if (safeB !== safeA) return safeB - safeA;
      return b.id - a.id;
    });
  }

  private formatPageRange(total: number, currentPage: number, pageSize: number): string {
    if (total === 0) return '0 Einträge';
    const start = (currentPage - 1) * pageSize + 1;
    const end = Math.min(start + pageSize - 1, total);
    return `${start}–${end} von ${total}`;
  }

  readonly totalFilteredCount = computed(() => this.sortedCompletedEmergencies().length);
  readonly totalPages = computed(() =>
    Math.max(1, Math.ceil(this.totalFilteredCount() / this.pageSize())),
  );
  readonly safeCurrentPage = computed(() =>
    Math.min(Math.max(1, this.currentPage()), this.totalPages()),
  );
  readonly pagedCompletedEmergencies = computed(() => {
    const start = (this.safeCurrentPage() - 1) * this.pageSize();
    return this.sortedCompletedEmergencies().slice(start, start + this.pageSize());
  });
  readonly pageRangeLabel = computed(() =>
    this.formatPageRange(this.totalFilteredCount(), this.safeCurrentPage(), this.pageSize()),
  );

  setActiveTab(tab: DashboardTab): void {
    this.activeTab.set(tab);
    this.hasUserSelectedTab = true;
  }

  jumpToLiveEmergencies(onlyUnassigned = false): void {
    this.setActiveTab('active');
    this.activeAssignmentFilter.set(onlyUnassigned ? 'unassigned' : 'all');
    this.activeCurrentPage.set(1);
  }

  onActiveSearchInput(value: string): void {
    this.activeSearchQuery.set(value);
    this.activeCurrentPage.set(1);
  }

  clearActiveSearch(): void {
    this.activeSearchQuery.set('');
    this.activeCurrentPage.set(1);
  }

  onActiveAssignmentChange(mode: ActiveAssignmentFilter): void {
    this.activeAssignmentFilter.set(mode);
    this.activeCurrentPage.set(1);
  }

  onActiveDurationChange(value: string): void {
    if (
      value === 'all' ||
      value === 'under30m' ||
      value === 'under2h' ||
      value === 'over2h' ||
      value === 'over24h'
    ) {
      this.activeDurationFilter.set(value);
      this.activeCurrentPage.set(1);
    }
  }

  resetActiveFilters(): void {
    this.activeSearchQuery.set('');
    this.activeAssignmentFilter.set('all');
    this.activeDurationFilter.set('all');
    this.activeCurrentPage.set(1);
  }

  onActivePageSizeChange(value: string | number): void {
    const parsed = Number(value);
    if (Number.isFinite(parsed) && parsed > 0) {
      this.activePageSize.set(parsed);
      this.activeCurrentPage.set(1);
    }
  }

  goToActivePage(page: number): void {
    const clamped = Math.min(Math.max(1, page), this.activeTotalPages());
    this.activeCurrentPage.set(clamped);
  }

  onSearchInput(value: string): void {
    this.searchQuery.set(value);
    this.currentPage.set(1);
  }

  clearSearch(): void {
    this.searchQuery.set('');
    this.currentPage.set(1);
  }

  onDateFilterChange(value: string): void {
    if (value === 'all' || value === 'today' || value === '7d' || value === '30d') {
      this.dateFilter.set(value);
      this.currentPage.set(1);
    }
  }

  onTypeFilterChange(value: string): void {
    this.typeFilter.set(value);
    this.currentPage.set(1);
  }

  onArchiveFilterChange(value: 'active' | 'archived'): void {
    this.archiveFilter.set(value);
    this.ensureValidTypeFilter();
    this.currentPage.set(1);
  }

  private ensureValidTypeFilter(): void {
    const currentType = this.typeFilter();
    if (currentType !== 'all' && !this.availableEmergencyTypes().includes(currentType)) {
      this.typeFilter.set('all');
      this.currentPage.set(1);
    }
  }

  resetFilters(): void {
    this.searchQuery.set('');
    this.dateFilter.set('all');
    this.typeFilter.set('all');
    this.currentPage.set(1);
  }

  onPageSizeChange(value: string | number): void {
    const parsed = Number(value);
    if (Number.isFinite(parsed) && parsed > 0) {
      this.pageSize.set(parsed);
      this.currentPage.set(1);
    }
  }

  goToPage(page: number): void {
    const clamped = Math.min(Math.max(1, page), this.totalPages());
    this.currentPage.set(clamped);
  }

  isOwnEmergency(emergency: DashboardEmergency): boolean {
    const currentUser = this.authService?.userName()?.trim().toLowerCase();
    const handler = emergency.handlerName?.trim().toLowerCase();
    return Boolean(currentUser && handler && currentUser === handler);
  }

  hasEmergencyType(emergency: DashboardEmergency): boolean {
    return Boolean(emergency.emergencyType?.trim());
  }

  hasAddress(emergency: DashboardEmergency): boolean {
    return Boolean(emergency.address?.trim());
  }

  getIncidentTypeLabel(emergency: DashboardEmergency): string {
    return emergency.emergencyType?.trim() || 'Nicht klassifiziert';
  }

  getLocationLabel(emergency: DashboardEmergency): string {
    return emergency.address?.trim() || 'Kein Standort';
  }

  getElapsedMinutes(emergency: DashboardEmergency): number | null {
    const startMs = new Date(emergency.startedAt).getTime();
    if (Number.isNaN(startMs)) return null;
    if (emergency.endedAt) {
      const endMs = new Date(emergency.endedAt).getTime();
      if (!Number.isNaN(endMs)) {
        return Math.max(0, Math.floor((endMs - startMs) / 60000));
      }
    }
    return Math.max(0, Math.floor((this.nowMs() - startMs) / 60000));
  }

  private formatDuration(totalMinutes: number): string {
    if (totalMinutes < 1) return '< 1 Min.';
    if (totalMinutes < 60) return `${totalMinutes} Min.`;
    if (totalMinutes >= 1440) {
      const days = Math.floor(totalMinutes / 1440);
      const remHours = Math.floor((totalMinutes % 1440) / 60);
      return remHours > 0 ? `${days} T, ${remHours} Std.` : `${days} T`;
    }
    const hours = Math.floor(totalMinutes / 60);
    const mins = totalMinutes % 60;
    return mins > 0 ? `${hours} Std. ${mins} Min.` : `${hours} Std.`;
  }

  getTimeframe(emergency: DashboardEmergency): {
    date: string;
    range: string;
    primary: string;
    secondary: string;
    fullTooltip: string;
    isOngoing: boolean;
  } {
    const start = new Date(emergency.startedAt);
    if (Number.isNaN(start.getTime())) {
      return {
        date: '–',
        range: '–',
        primary: '–',
        secondary: '–',
        fullTooltip: 'Kein gültiger Zeitstempel',
        isOngoing: false,
      };
    }

    const pad2 = (n: number): string => String(n).padStart(2, '0');
    const shortDateStr = `${pad2(start.getDate())}.${pad2(start.getMonth() + 1)}.`;
    const dateStr = `${shortDateStr}${start.getFullYear()}`;
    const startTime = `${pad2(start.getHours())}:${pad2(start.getMinutes())}`;

    if (!emergency.endedAt) {
      if (emergency.status === 'Active') {
        const elapsedMin = Math.max(0, Math.floor((this.nowMs() - start.getTime()) / 60000));
        const durationText = this.formatDuration(elapsedMin);
        const now = new Date(this.nowMs());
        const isToday =
          start.getFullYear() === now.getFullYear() &&
          start.getMonth() === now.getMonth() &&
          start.getDate() === now.getDate();
        const sinceText = isToday ? `seit ${startTime}` : `seit ${shortDateStr}, ${startTime}`;
        const exactHours = Math.floor(elapsedMin / 60);
        const exactMins = elapsedMin % 60;
        const fullTooltip = `Gestartet am ${dateStr} um ${startTime} Uhr (${exactHours} Std. ${exactMins} Min.)`;
        return {
          date: dateStr,
          range: `${startTime} – laufend (${durationText})`,
          primary: durationText,
          secondary: sinceText,
          fullTooltip,
          isOngoing: true,
        };
      }
      const openEndText = `ab ${startTime} · Ende offen`;
      return {
        date: dateStr,
        range: openEndText,
        primary: dateStr,
        secondary: openEndText,
        fullTooltip: `Gestartet am ${dateStr} um ${startTime} Uhr (Ende offen)`,
        isOngoing: false,
      };
    }

    const end = new Date(emergency.endedAt);
    if (Number.isNaN(end.getTime())) {
      const openEndText = `ab ${startTime} · Ende offen`;
      return {
        date: dateStr,
        range: openEndText,
        primary: dateStr,
        secondary: openEndText,
        fullTooltip: `Gestartet am ${dateStr} um ${startTime} Uhr (Ende offen)`,
        isOngoing: false,
      };
    }

    const endTime = `${pad2(end.getHours())}:${pad2(end.getMinutes())}`;
    const sameDay =
      start.getFullYear() === end.getFullYear() &&
      start.getMonth() === end.getMonth() &&
      start.getDate() === end.getDate();
    const durationMin = Math.max(0, Math.round((end.getTime() - start.getTime()) / 60000));
    const durationLabel = this.formatDuration(durationMin);

    const endDateShort = `${pad2(end.getDate())}.${pad2(end.getMonth() + 1)}.`;
    const range = sameDay
      ? `${startTime} – ${endTime} · ${durationLabel}`
      : `${startTime} – ${endDateShort} ${endTime} · ${durationLabel}`;

    return {
      date: dateStr,
      range,
      primary: dateStr,
      secondary: range,
      fullTooltip: `${dateStr}, ${startTime} – ${sameDay ? '' : `${endDateShort}${end.getFullYear()}, `}${endTime} (${durationLabel})`,
      isOngoing: false,
    };
  }

  ngOnInit(): void {
    this.loadEmergencies();
    this.refreshInterval = setInterval(() => {
      this.nowMs.set(Date.now());
      this.loadEmergencies(true);
    }, 15000);
  }

  ngOnDestroy(): void {
    if (this.refreshInterval) {
      clearInterval(this.refreshInterval);
    }
    if (this.closeModalTimer) {
      clearTimeout(this.closeModalTimer);
    }
    if (this.noticeTimer) {
      clearTimeout(this.noticeTimer);
    }
    if (this.saveSuccessTimer) {
      clearTimeout(this.saveSuccessTimer);
    }
    this.emergenciesSub?.unsubscribe();
    this.protocolLoadSub?.unsubscribe();
    this.batchExportSub?.unsubscribe();
    this.batchArchiveSub?.unsubscribe();
    for (const sub of this.singlePdfSubs.values()) {
      sub.unsubscribe();
    }
    this.singlePdfSubs.clear();
    if (this.pendingDeactivate$) {
      this.pendingDeactivate$.next(false);
      this.pendingDeactivate$.complete();
      this.pendingDeactivate$ = undefined;
    }
  }

  private setIdInSet(
    sig: { update: (fn: (prev: Set<number>) => Set<number>) => void },
    id: number,
    present: boolean,
  ): void {
    sig.update((prev) => {
      if (present === prev.has(id)) return prev;
      const next = new Set(prev);
      if (present) {
        next.add(id);
      } else {
        next.delete(id);
      }
      return next;
    });
  }

  isArchivingRow(id: number): boolean {
    return this.archivingRowIds().has(id);
  }

  isExportingPdf(id: number): boolean {
    return this.exportingPdfIds().has(id);
  }

  private normalizeProtocol(protocol: EmergencyProtocol): EmergencyProtocol {
    const rawInjured = protocol.injuredCount as unknown;
    let injuredCount: string | number = '';
    if (typeof rawInjured === 'number') {
      injuredCount = Number.isFinite(rawInjured) && rawInjured >= 0 ? Math.trunc(rawInjured) : '';
    } else if (typeof rawInjured === 'string') {
      const trimmed = rawInjured.trim();
      if (trimmed !== '') {
        const parsed = Number(trimmed);
        injuredCount = Number.isFinite(parsed) && parsed >= 0 ? Math.trunc(parsed) : trimmed;
      }
    }

    return {
      ...protocol,
      type: protocol.type ?? '',
      callerName: protocol.callerName ?? '',
      callerType: protocol.callerType ?? '',
      callbackNumber: protocol.callbackNumber ?? '',
      address: protocol.address ?? '',
      injuredCount,
      description: protocol.description ?? '',
      dispatcherName: protocol.dispatcherName ?? '',
      date: protocol.date ?? '',
      time: protocol.time ?? '',
      alarmedRD: Boolean(protocol.alarmedRD),
      alarmedNA: Boolean(protocol.alarmedNA),
      alarmedPol: Boolean(protocol.alarmedPol),
      alarmedFW: Boolean(protocol.alarmedFW),
    };
  }

  private showNotice(
    notice: {
      kind: 'info' | 'error';
      message: string;
      undoEmergency?: DashboardEmergency;
      retryAction?: () => void;
      retryLabel?: string;
    },
    durationMs?: number,
  ): void {
    if (this.noticeTimer) {
      clearTimeout(this.noticeTimer);
      this.noticeTimer = undefined;
    }
    this.actionNotice.set(notice);

    const effectiveDuration =
      durationMs ?? (notice.kind === 'error' || Boolean(notice.undoEmergency) ? 8000 : 5000);
    if (effectiveDuration <= 0) {
      this.noticeRemainingMs = 0;
      return;
    }

    this.noticeRemainingMs = effectiveDuration;
    this.noticeTimerStartedAt = Date.now();
    this.noticeTimer = setTimeout(() => {
      this.actionNotice.set(null);
      this.noticeTimer = undefined;
      this.noticeRemainingMs = 0;
    }, effectiveDuration);
  }

  pauseNoticeTimer(): void {
    if (!this.noticeTimer) return;
    clearTimeout(this.noticeTimer);
    this.noticeTimer = undefined;
    const elapsed = Date.now() - this.noticeTimerStartedAt;
    this.noticeRemainingMs = Math.max(0, this.noticeRemainingMs - elapsed);
  }

  resumeNoticeTimer(): void {
    const notice = this.actionNotice();
    if (!notice || this.noticeTimer || this.noticeRemainingMs <= 0) {
      return;
    }

    const delay = Math.max(1000, this.noticeRemainingMs);
    this.noticeTimerStartedAt = Date.now();
    this.noticeTimer = setTimeout(() => {
      this.actionNotice.set(null);
      this.noticeTimer = undefined;
      this.noticeRemainingMs = 0;
    }, delay);
  }

  dismissNotice(): void {
    if (this.noticeTimer) {
      clearTimeout(this.noticeTimer);
      this.noticeTimer = undefined;
    }
    this.noticeRemainingMs = 0;
    this.actionNotice.set(null);
  }

  undoArchiveFromNotice(): void {
    const emergency = this.actionNotice()?.undoEmergency;
    if (!emergency) return;
    this.dismissNotice();
    this.unarchiveEmergency(emergency, new Event('click'));
  }

  retryFromNotice(): void {
    const retry = this.actionNotice()?.retryAction;
    if (!retry) return;
    this.dismissNotice();
    retry();
  }

  @HostListener('window:beforeunload', ['$event'])
  onBeforeUnload(event: BeforeUnloadEvent): void {
    if (this.hasUnsavedChanges() || this.isSavingProtocol()) {
      event.preventDefault();
      event.returnValue = '';
    }
  }

  canDeactivate(): boolean | Observable<boolean> {
    if (this.isSavingProtocol()) {
      return false;
    }
    if (!this.hasUnsavedChanges()) {
      return true;
    }
    if (this.pendingDeactivate$) {
      this.pendingDeactivate$.next(false);
      this.pendingDeactivate$.complete();
    }
    this.pendingDeactivate$ = new Subject<boolean>();
    this.discardIntent = 'navigate';
    this.showDiscardConfirm.set(true);
    setTimeout(() => this.discardKeepBtn?.nativeElement?.focus(), 0);
    return this.pendingDeactivate$.asObservable();
  }

  @HostListener('window:keydown', ['$event'])
  onKeyDown(event: KeyboardEvent): void {
    if (document.querySelector('.alarm-overlay') || this.selectedEmergency()) return;
    if (event.ctrlKey || event.metaKey || event.altKey) return;
    const target = event.target as HTMLElement | null;
    if (
      target &&
      (target.matches('input, textarea, select') || target.isContentEditable)
    ) {
      return;
    }

    if (!event.shiftKey && (event.key === 'ArrowLeft' || event.key === 'ArrowRight')) {
      event.preventDefault();
      const inTablist = Boolean(target?.closest('.workspace-tabs'));
      const nextTab: DashboardTab = inTablist
        ? (this.activeTab() === 'active' ? 'history' : 'active')
        : (event.key === 'ArrowLeft' ? 'active' : 'history');
      this.setActiveTab(nextTab);
      if (inTablist) {
        (nextTab === 'active'
          ? this.tabActiveBtn
          : this.tabHistoryBtn
        )?.nativeElement?.focus();
      }
      return;
    }

    if (event.key === '/') {
      event.preventDefault();
      if (this.activeTab() === 'active') {
        this.activeSearchInput?.nativeElement?.focus();
      } else {
        this.searchInput?.nativeElement?.focus();
      }
      return;
    }

    if (event.key === '1') {
      event.preventDefault();
      this.setActiveTab('active');
      return;
    }

    if (event.key === '2') {
      event.preventDefault();
      this.setActiveTab('history');
      return;
    }

    if (event.key === 'r' || event.key === 'R') {
      if (!this.loading() && !this.refreshing()) {
        event.preventDefault();
        this.loadEmergencies(this.hasLoadedOnce());
      }
    }
  }

  @HostListener('window:keydown.escape')
  onEscapeKey(): void {
    if (document.querySelector('.alarm-overlay')) return;
    if (!this.selectedEmergency()) {
      if (this.activeTab() === 'active') {
        if (this.activeSearchQuery().trim().length > 0) {
          this.clearActiveSearch();
        }
        return;
      }
      if (this.selectedCount() > 0) {
        this.clearSelection();
      } else if (this.searchQuery().trim().length > 0) {
        this.clearSearch();
      }
      return;
    }
    if (this.isModalBusy()) return;
    if (this.showDiscardConfirm()) {
      this.cancelDiscardProtocolChanges();
      return;
    }
    this.closeProtocolDialog();
  }

  loadEmergencies(silent = false): void {
    silent ? this.refreshing.set(true) : this.loading.set(true);
    this.emergenciesSub?.unsubscribe();

    this.emergenciesSub = this.dashboardService.getEmergencies().subscribe({
      next: (emergencies) => {
        this.emergencies.set(emergencies);
        if (!this.hasLoadedOnce() && !this.hasUserSelectedTab) {
          this.activeTab.set(this.activeEmergencies().length > 0 ? 'active' : 'history');
        }
        this.hasLoadedOnce.set(true);
        this.lastUpdatedAt.set(new Date());
        this.nowMs.set(Date.now());
        const validHistoryIds = new Set(
          emergencies
            .filter((e) => e.status !== 'Active' || Boolean(e.isArchived))
            .map((e) => e.id),
        );
        this.selectedIds.update((prev) => {
          const next = new Set<number>();
          for (const id of prev) {
            if (validHistoryIds.has(id)) next.add(id);
          }
          return next;
        });
        const currentSelected = this.selectedEmergency();
        if (currentSelected) {
          const refreshed = emergencies.find((e) => e.id === currentSelected.id);
          if (refreshed) {
            this.selectedEmergency.set(refreshed);
          }
        }
        this.ensureValidTypeFilter();
        this.error.set('');
        this.refreshError.set('');
        this.loading.set(false);
        this.refreshing.set(false);
      },
      error: () => {
        if (this.hasLoadedOnce() || (silent && this.emergencies().length > 0)) {
          const stand = this.lastUpdatedLabel();
          this.refreshError.set(
            stand
              ? `Verbindung unterbrochen – Stand ${stand} Uhr`
              : 'Verbindung unterbrochen – Daten möglicherweise veraltet.',
          );
        } else {
          this.error.set(
            'Verbindung zum Server fehlgeschlagen. Bitte Netzwerk oder Backend prüfen und erneut versuchen.',
          );
        }
        this.loading.set(false);
        this.refreshing.set(false);
      },
    });
  }

  // ── Protokoll im Nachhinein aufrufen und bearbeiten (Issue 133) ──
  onRowDblClick(emergency: DashboardEmergency, event: MouseEvent): void {
    const target = event.target as HTMLElement | null;
    if (target?.closest('button, a, input, label.checkbox-hit, select')) return;
    this.openProtocolDialog(emergency, event, false);
  }

  onRowKeyDown(emergency: DashboardEmergency, event: KeyboardEvent): void {
    if (event.key !== 'Enter') return;
    const target = event.target as HTMLElement | null;
    if (target?.closest('button, a, input, label.checkbox-hit, select')) return;
    event.preventDefault();
    this.openProtocolDialog(emergency, event, false);
  }

  openProtocolDialog(emergency: DashboardEmergency, event?: Event, startInEditMode = false): void {
    if (this.closeModalTimer) {
      clearTimeout(this.closeModalTimer);
      this.closeModalTimer = undefined;
    }
    if (this.saveSuccessTimer) {
      clearTimeout(this.saveSuccessTimer);
      this.saveSuccessTimer = undefined;
    }
    this.protocolLoadSub?.unsubscribe();

    if (event) {
      this.lastProtocolTriggerEl = resolveTriggerElement(event);
    }
    this.protocolOriginStyle.set(computeOriginVars(this.lastProtocolTriggerEl));
    this.isClosingProtocolModal.set(false);

    this.selectedEmergency.set(emergency);
    this.selectedProtocol.set(null);
    this.loadingProtocol.set(true);
    this.protocolLoadError.set('');
    this.protocolActionError.set('');
    this.showDiscardConfirm.set(false);
    this.pendingEditMode = startInEditMode;
    this.isEditingProtocol.set(false);
    this.saveSuccess.set(false);
    this.discardIntent = 'close';

    const requestedId = emergency.id;
    const requestSeq = ++this.protocolRequestSeq;

    this.protocolLoadSub = this.emergencyService.getProtocolByEmergencyId(requestedId).subscribe({
      next: (protocol) => {
        if (this.selectedEmergency()?.id !== requestedId || this.protocolRequestSeq !== requestSeq) {
          return;
        }
        const normalized = this.normalizeProtocol(protocol);
        this.selectedProtocol.set(normalized);
        this.initialProtocolSnapshot = JSON.stringify(normalized);
        this.hasUnsavedChanges.set(false);
        this.isEditingProtocol.set(startInEditMode);
        this.loadingProtocol.set(false);
      },
      error: (err) => {
        if (this.selectedEmergency()?.id !== requestedId || this.protocolRequestSeq !== requestSeq) {
          return;
        }
        console.error('Fehler beim Laden des Einsatzprotokolls', err);
        this.isEditingProtocol.set(false);
        this.protocolLoadError.set('Das Einsatzprotokoll konnte nicht geladen werden.');
        this.loadingProtocol.set(false);
      },
    });
  }

  retryLoadProtocol(): void {
    const selected = this.selectedEmergency();
    if (!selected) return;
    this.openProtocolDialog(selected, undefined, this.pendingEditMode);
  }

  closeProtocolDialog(force = false): void {
    if (!this.selectedEmergency() || this.isClosingProtocolModal()) return;
    if (!force && this.isModalBusy()) return;
    if (!force && this.hasUnsavedChanges()) {
      this.discardIntent = 'close';
      this.showDiscardConfirm.set(true);
      setTimeout(() => this.discardKeepBtn?.nativeElement?.focus(), 0);
      return;
    }

    this.protocolLoadSub?.unsubscribe();
    this.protocolLoadSub = undefined;
    this.protocolRequestSeq++;
    if (this.saveSuccessTimer) {
      clearTimeout(this.saveSuccessTimer);
      this.saveSuccessTimer = undefined;
    }

    const triggerEl = this.lastProtocolTriggerEl;
    this.showDiscardConfirm.set(false);
    this.protocolOriginStyle.set(computeOriginVars(triggerEl));
    this.isClosingProtocolModal.set(true);
    this.closeModalTimer = setTimeout(() => {
      this.selectedEmergency.set(null);
      this.selectedProtocol.set(null);
      this.protocolLoadError.set('');
      this.protocolActionError.set('');
      this.saveSuccess.set(false);
      this.hasUnsavedChanges.set(false);
      this.isEditingProtocol.set(false);
      this.initialProtocolSnapshot = '';
      this.discardIntent = 'close';
      this.isClosingProtocolModal.set(false);
      this.closeModalTimer = undefined;
      if (triggerEl?.isConnected) {
        triggerEl.focus();
      }
    }, ORIGIN_CLOSE_DURATION_MS);
  }

  startEditingProtocol(): void {
    if (!this.selectedProtocol() || this.loadingProtocol()) return;
    if (this.saveSuccessTimer) {
      clearTimeout(this.saveSuccessTimer);
      this.saveSuccessTimer = undefined;
    }
    this.protocolActionError.set('');
    this.saveSuccess.set(false);
    this.isEditingProtocol.set(true);
  }

  cancelEditingProtocol(): void {
    if (this.hasUnsavedChanges()) {
      this.discardIntent = 'cancel-edit';
      this.showDiscardConfirm.set(true);
      setTimeout(() => this.discardKeepBtn?.nativeElement?.focus(), 0);
      return;
    }
    this.showDiscardConfirm.set(false);
    this.isEditingProtocol.set(false);
  }

  confirmDiscardProtocolChanges(): void {
    if (this.discardIntent === 'navigate') {
      this.hasUnsavedChanges.set(false);
      this.showDiscardConfirm.set(false);
      this.discardIntent = 'close';
      this.pendingDeactivate$?.next(true);
      this.pendingDeactivate$?.complete();
      this.pendingDeactivate$ = undefined;
      return;
    }
    if (this.discardIntent === 'cancel-edit') {
      if (this.initialProtocolSnapshot) {
        this.selectedProtocol.set(JSON.parse(this.initialProtocolSnapshot));
      }
      this.hasUnsavedChanges.set(false);
      this.showDiscardConfirm.set(false);
      this.isEditingProtocol.set(false);
      this.discardIntent = 'close';
      return;
    }
    this.closeProtocolDialog(true);
  }

  cancelDiscardProtocolChanges(): void {
    this.showDiscardConfirm.set(false);
    if (this.discardIntent === 'navigate') {
      this.discardIntent = 'close';
      this.pendingDeactivate$?.next(false);
      this.pendingDeactivate$?.complete();
      this.pendingDeactivate$ = undefined;
    }
  }

  dismissProtocolActionError(): void {
    this.protocolActionError.set('');
  }

  onProtocolChanged(updated: EmergencyProtocol): void {
    const normalized = this.normalizeProtocol(updated);
    this.selectedProtocol.set(normalized);
    this.protocolActionError.set('');
    this.showDiscardConfirm.set(false);
    this.hasUnsavedChanges.set(JSON.stringify(normalized) !== this.initialProtocolSnapshot);
  }

  saveSelectedProtocol(): void {
    const rawProto = this.selectedProtocol();
    if (!rawProto) return;

    const proto = this.normalizeProtocol(rawProto);
    const protocolId = proto.id;
    if (!protocolId) {
      this.protocolActionError.set('Keine Protokoll-ID vorhanden.');
      return;
    }

    this.protocolActionError.set('');
    this.isSavingProtocol.set(true);
    this.emergencyService.saveProtocolById(protocolId, proto).subscribe({
      next: () => {
        this.isSavingProtocol.set(false);
        const current = this.selectedProtocol();
        this.initialProtocolSnapshot = JSON.stringify(current ? this.normalizeProtocol(current) : proto);
        this.hasUnsavedChanges.set(false);
        this.showDiscardConfirm.set(false);
        this.isEditingProtocol.set(false);
        this.saveSuccess.set(true);
        if (this.saveSuccessTimer) {
          clearTimeout(this.saveSuccessTimer);
        }
        this.saveSuccessTimer = setTimeout(() => {
          this.saveSuccess.set(false);
          this.saveSuccessTimer = undefined;
        }, 3000);
        // Dashboard im Hintergrund aktualisieren, falls Art oder Adresse angepasst wurden
        this.loadEmergencies(true);
      },
      error: (err) => {
        console.error('Fehler beim Speichern des Protokolls', err);
        this.isSavingProtocol.set(false);
        this.protocolActionError.set(
          'Änderungen konnten nicht gespeichert werden. Ihre Eingaben bleiben erhalten – bitte erneut versuchen.',
        );
      },
    });
  }

  // ── Notfall archivieren / wiederherstellen (Issue 150) ──
  archiveEmergency(emergency: DashboardEmergency, event?: Event): void {
    event?.stopPropagation();
    if (this.isArchivingRow(emergency.id) || this.isArchivingProtocol()) return;

    const fromModal = !event && this.selectedEmergency()?.id === emergency.id;
    if (emergency.status === 'Active') {
      const msg = 'Aktive Notrufe können erst nach Einsatzende archiviert werden.';
      if (fromModal) {
        this.protocolActionError.set(msg);
      } else {
        this.showNotice({ kind: 'error', message: msg });
      }
      return;
    }

    if (fromModal) {
      this.protocolActionError.set('');
      this.isArchivingProtocol.set(true);
    } else {
      this.setIdInSet(this.archivingRowIds, emergency.id, true);
    }

    this.dashboardService.archiveEmergency(emergency.id).subscribe({
      next: () => {
        const archivedAt = new Date().toISOString();
        const updatedEmergency = { ...emergency, isArchived: true, archivedAt };
        this.emergencies.update((list) =>
          list.map((e) => (e.id === emergency.id ? updatedEmergency : e)),
        );
        this.setIdInSet(this.selectedIds, emergency.id, false);
        this.ensureValidTypeFilter();

        if (fromModal) {
          this.isArchivingProtocol.set(false);
          this.hasUnsavedChanges.set(false);
          this.closeProtocolDialog(true);
        } else {
          this.setIdInSet(this.archivingRowIds, emergency.id, false);
          if (this.selectedEmergency()?.id === emergency.id) {
            this.selectedEmergency.set(updatedEmergency);
          }
        }

        this.showNotice({
          kind: 'info',
          message: `Notfall #${emergency.id} wurde archiviert.`,
          undoEmergency: updatedEmergency,
        });
      },
      error: (err) => {
        console.error('Fehler beim Archivieren des Notfalls', err);
        this.isArchivingProtocol.set(false);
        this.setIdInSet(this.archivingRowIds, emergency.id, false);
        if (fromModal) {
          this.protocolActionError.set('Der Notfall konnte nicht archiviert werden.');
        } else {
          this.showNotice({
            kind: 'error',
            message: `Notfall #${emergency.id} konnte nicht archiviert werden.`,
            retryAction: () => this.archiveEmergency(emergency, new Event('click')),
          });
        }
      },
    });
  }

  unarchiveEmergency(emergency: DashboardEmergency, event?: Event): void {
    event?.stopPropagation();
    if (this.isArchivingRow(emergency.id) || this.isArchivingProtocol()) return;

    const fromModal = !event && this.selectedEmergency()?.id === emergency.id;
    if (fromModal) {
      this.protocolActionError.set('');
      this.isArchivingProtocol.set(true);
    } else {
      this.setIdInSet(this.archivingRowIds, emergency.id, true);
    }

    this.dashboardService.unarchiveEmergency(emergency.id).subscribe({
      next: () => {
        const updatedEmergency = { ...emergency, isArchived: false, archivedAt: null };
        this.emergencies.update((list) =>
          list.map((e) => (e.id === emergency.id ? updatedEmergency : e)),
        );
        this.setIdInSet(this.selectedIds, emergency.id, false);
        this.ensureValidTypeFilter();
        this.isArchivingProtocol.set(false);
        this.setIdInSet(this.archivingRowIds, emergency.id, false);
        if (this.selectedEmergency()?.id === emergency.id) {
          this.selectedEmergency.set(updatedEmergency);
        }
        this.showNotice(
          { kind: 'info', message: `Notfall #${emergency.id} wurde wiederhergestellt.` },
          5000,
        );
      },
      error: (err) => {
        console.error('Fehler beim Wiederherstellen des Notfalls', err);
        this.isArchivingProtocol.set(false);
        this.setIdInSet(this.archivingRowIds, emergency.id, false);
        if (fromModal) {
          this.protocolActionError.set('Der Notfall konnte nicht wiederhergestellt werden.');
        } else {
          this.showNotice({
            kind: 'error',
            message: `Notfall #${emergency.id} konnte nicht wiederhergestellt werden.`,
            retryAction: () => this.unarchiveEmergency(emergency, new Event('click')),
          });
        }
      },
    });
  }

  toggleArchiveSelectedEmergency(): void {
    const emergency = this.selectedEmergency();
    if (!emergency) return;
    if (!emergency.isArchived && emergency.status === 'Active') {
      this.protocolActionError.set('Aktive Notrufe können erst nach Einsatzende archiviert werden.');
      return;
    }
    if (!emergency.isArchived && this.hasUnsavedChanges()) {
      this.protocolActionError.set(
        'Bitte speichern Sie Ihre Änderungen, bevor Sie den Notfall archivieren.',
      );
      return;
    }
    if (emergency.isArchived) {
      this.unarchiveEmergency(emergency);
    } else {
      this.archiveEmergency(emergency);
    }
  }

  // ── Multi-Select & Sammel-PDF-Export (Issue 149) ──
  isSelected(id: number): boolean {
    return this.selectedIds().has(id);
  }

  areAllSelected(list: DashboardEmergency[]): boolean {
    return list.length > 0 && list.every((emergency) => this.selectedIds().has(emergency.id));
  }

  areSomeSelected(list: DashboardEmergency[]): boolean {
    const selectedInList = list.filter((emergency) => this.selectedIds().has(emergency.id)).length;
    return selectedInList > 0 && selectedInList < list.length;
  }

  toggleSelection(id: number, event?: Event): void {
    event?.stopPropagation();
    this.batchExportError.set('');
    this.selectedIds.update((prev) => {
      const next = new Set(prev);
      if (next.has(id)) {
        next.delete(id);
      } else {
        next.add(id);
      }
      return next;
    });
  }

  toggleSelectAll(list: DashboardEmergency[], event?: Event): void {
    event?.stopPropagation();
    this.batchExportError.set('');
    const allSelected = this.areAllSelected(list);
    this.selectedIds.update((prev) => {
      const next = new Set(prev);
      for (const emergency of list) {
        if (allSelected) {
          next.delete(emergency.id);
        } else {
          next.add(emergency.id);
        }
      }
      return next;
    });
  }

  clearSelection(): void {
    this.selectedIds.set(new Set());
    this.batchExportError.set('');
  }

  exportSelectedPdfs(): void {
    const ids = this.selectedIds();
    const selected = this.emergencies().filter((emergency) => ids.has(emergency.id));
    if (selected.length === 0 || this.isBatchExporting() || this.isBatchArchiving()) return;

    this.batchExportSub?.unsubscribe();
    this.isBatchExporting.set(true);
    this.batchExportError.set('');

    this.batchExportSub = forkJoin(
      selected.map((emergency) =>
        this.emergencyService.getProtocolByEmergencyId(emergency.id).pipe(
          map((protocol) => ({
            ok: true as const,
            emergency,
            protocol,
            meta: this.getEmergencyMeta(emergency),
          })),
          catchError(() => of({ ok: false as const, emergency })),
        ),
      ),
    ).subscribe({
      next: async (results) => {
        const validItems = results
          .filter((item): item is { ok: true; emergency: DashboardEmergency; protocol: EmergencyProtocol; meta: PdfExportMetadata } => item.ok)
          .map(({ protocol, meta }) => ({ protocol, meta }));
        const failedIds = results.filter((item) => !item.ok).map((item) => item.emergency.id);

        if (validItems.length === 0) {
          this.batchExportError.set(
            `Ausgewählte Protokolle konnten nicht geladen werden (${failedIds.map((id) => `#${id}`).join(', ')}).`,
          );
          this.isBatchExporting.set(false);
          return;
        }
        try {
          await this.pdfExportService.exportMultipleProtocols(validItems);
          if (failedIds.length > 0) {
            this.selectedIds.set(new Set(failedIds));
            this.batchExportError.set(
              `${validItems.length} von ${results.length} Protokollen exportiert. Fehlgeschlagen: ${failedIds.map((id) => `#${id}`).join(', ')} – Auswahl auf fehlgeschlagene reduziert.`,
            );
          } else {
            this.clearSelection();
          }
        } catch (err) {
          console.error('Fehler beim Sammel-PDF-Export', err);
          this.batchExportError.set('PDF-Export fehlgeschlagen. Auswahl bleibt erhalten.');
        } finally {
          this.isBatchExporting.set(false);
        }
      },
      error: () => {
        this.batchExportError.set('Ausgewählte Protokolle konnten nicht geladen werden.');
        this.isBatchExporting.set(false);
      },
    });
  }

  archiveSelectedEmergencies(): void {
    const targets = this.selectedArchivableEmergencies();
    if (targets.length === 0 || this.isBatchArchiving() || this.isBatchExporting()) return;

    this.batchArchiveSub?.unsubscribe();
    this.isBatchArchiving.set(true);
    this.batchExportError.set('');

    this.batchArchiveSub = forkJoin(
      targets.map((emergency) =>
        this.dashboardService.archiveEmergency(emergency.id).pipe(
          map(() => ({ ok: true as const, emergency })),
          catchError(() => of({ ok: false as const, emergency })),
        ),
      ),
    ).subscribe({
      next: (results) => {
        const archivedAt = new Date().toISOString();
        const succeededIds = new Set(
          results.filter((r) => r.ok).map((r) => r.emergency.id),
        );
        const failedIds = results.filter((r) => !r.ok).map((r) => r.emergency.id);

        if (succeededIds.size > 0) {
          this.emergencies.update((list) =>
            list.map((e) =>
              succeededIds.has(e.id) ? { ...e, isArchived: true, archivedAt } : e,
            ),
          );
          this.selectedIds.update((prev) => {
            const next = new Set(prev);
            for (const id of succeededIds) {
              next.delete(id);
            }
            return next;
          });
          this.ensureValidTypeFilter();
        }

        this.isBatchArchiving.set(false);
        if (failedIds.length > 0) {
          this.batchExportError.set(
            `${succeededIds.size} von ${results.length} archiviert. Fehlgeschlagen: ${failedIds.map((id) => `#${id}`).join(', ')}.`,
          );
        } else {
          this.showNotice(
            {
              kind: 'info',
              message:
                succeededIds.size === 1
                  ? `Notfall #${Array.from(succeededIds)[0]} wurde archiviert.`
                  : `${succeededIds.size} Notfälle wurden archiviert.`,
            },
            5000,
          );
        }
      },
      error: () => {
        this.isBatchArchiving.set(false);
        this.batchExportError.set('Sammel-Archivierung fehlgeschlagen.');
      },
    });
  }

  // ── PDF-Export des Einsatzprotokolls (Issue 97) ──
  private reportPdfError(emergency: DashboardEmergency, fromModal: boolean, message: string): void {
    if (fromModal && this.selectedEmergency()?.id === emergency.id) {
      this.protocolActionError.set(message);
    } else {
      this.showNotice({
        kind: 'error',
        message,
        retryAction: () => this.exportEmergencyPdf(emergency, new Event('click')),
      });
    }
  }

  exportEmergencyPdf(emergency: DashboardEmergency, event?: Event): void {
    event?.stopPropagation();
    if (this.isExportingPdf(emergency.id)) return;

    const isOpenInModal = this.selectedEmergency()?.id === emergency.id;
    const fromModal = !event && isOpenInModal;
    if (fromModal && this.hasUnsavedChanges()) {
      this.protocolActionError.set(
        'Bitte speichern Sie Ihre Änderungen, bevor Sie das Protokoll als PDF exportieren.',
      );
      return;
    }

    this.setIdInSet(this.exportingPdfIds, emergency.id, true);
    this.singlePdfSubs.get(emergency.id)?.unsubscribe();

    if (isOpenInModal && this.selectedProtocol() && !this.hasUnsavedChanges()) {
      if (fromModal) {
        this.protocolActionError.set('');
      }
      void this.pdfExportService
        .exportProtocol(this.selectedProtocol()!, this.getEmergencyMeta(emergency))
        .catch((err) => {
          console.error('Fehler beim Erzeugen des PDF-Exports', err);
          this.reportPdfError(emergency, fromModal, `PDF-Export für #${emergency.id} fehlgeschlagen.`);
        })
        .finally(() => {
          this.setIdInSet(this.exportingPdfIds, emergency.id, false);
        });
      return;
    }

    const sub = this.emergencyService.getProtocolByEmergencyId(emergency.id).subscribe({
      next: async (proto) => {
        try {
          await this.pdfExportService.exportProtocol(
            this.normalizeProtocol(proto),
            this.getEmergencyMeta(emergency),
          );
        } catch (err) {
          console.error('Fehler beim Erzeugen des PDF-Exports', err);
          this.reportPdfError(emergency, fromModal, `PDF-Export für #${emergency.id} fehlgeschlagen.`);
        } finally {
          this.setIdInSet(this.exportingPdfIds, emergency.id, false);
          this.singlePdfSubs.delete(emergency.id);
        }
      },
      error: (err) => {
        console.error('Fehler beim Abrufen des Protokolls für PDF-Export', err);
        this.setIdInSet(this.exportingPdfIds, emergency.id, false);
        this.singlePdfSubs.delete(emergency.id);
        this.reportPdfError(
          emergency,
          fromModal,
          `Protokoll #${emergency.id} für den PDF-Export konnte nicht geladen werden.`,
        );
      },
    });
    this.singlePdfSubs.set(emergency.id, sub);
  }

  getEmergencyMeta(emergency: DashboardEmergency): PdfExportMetadata {
    return {
      emergencyId: emergency.id,
      startedAt: emergency.startedAt,
      endedAt: emergency.endedAt,
      status: emergency.isArchived
        ? 'Archiviert'
        : emergency.status === 'Active'
          ? 'Aktiv'
          : 'Beendet',
      isArchived: Boolean(emergency.isArchived),
    };
  }

  get currentSelectedMeta(): PdfExportMetadata | null {
    const em = this.selectedEmergency();
    return em ? this.getEmergencyMeta(em) : null;
  }
}
