import { CommonModule } from '@angular/common';
import { Component, computed, ElementRef, HostListener, inject, OnDestroy, OnInit, signal, ViewChild } from '@angular/core';
import { catchError, forkJoin, map, of } from 'rxjs';
import { MatButtonModule } from '@angular/material/button';
import { MatIconModule } from '@angular/material/icon';
import { MatTooltipModule } from '@angular/material/tooltip';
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
  readonly isArchivingProtocol = signal<boolean>(false);
  readonly archivingRowId = signal<number | null>(null);
  readonly exportingPdfId = signal<number | null>(null);
  readonly actionNotice = signal<{
    kind: 'info' | 'error';
    message: string;
    undoEmergency?: DashboardEmergency;
  } | null>(null);

  private refreshInterval?: ReturnType<typeof setInterval>;
  private noticeTimer?: ReturnType<typeof setTimeout>;

  readonly emergencies = signal<DashboardEmergency[]>([]);
  readonly loading = signal(true);
  readonly refreshing = signal(false);
  readonly error = signal('');

  // Suche, Filter & Paginierung (Issue 148)
  readonly searchQuery = signal<string>('');
  readonly dateFilter = signal<'all' | 'today' | '7d' | '30d'>('all');
  readonly typeFilter = signal<string>('all');
  readonly archiveFilter = signal<'active' | 'archived' | 'all'>('active');
  readonly pageSize = signal<number>(5);
  readonly pageSizeOptions = [5, 10, 25, 50];
  readonly currentPage = signal<number>(1);

  // Multi-Select & Sammel-Export (Issue 149)
  readonly selectedIds = signal<Set<number>>(new Set());
  readonly isBatchExporting = signal<boolean>(false);
  readonly batchExportError = signal<string>('');
  readonly selectedCount = computed(() => this.selectedIds().size);
  readonly hiddenSelectedCount = computed(() => {
    const ids = this.selectedIds();
    if (ids.size === 0) return 0;
    const visible = new Set<number>([
      ...this.activeEmergencies().map((e) => e.id),
      ...this.pagedCompletedEmergencies().map((e) => e.id),
    ]);
    let hidden = 0;
    for (const id of ids) {
      if (!visible.has(id)) hidden++;
    }
    return hidden;
  });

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
  readonly saveSuccess = signal<boolean>(false);
  readonly hasUnsavedChanges = signal<boolean>(false);
  readonly isClosingProtocolModal = signal<boolean>(false);
  readonly protocolOriginStyle = signal<Record<string, string>>({});
  private initialProtocolSnapshot = '';
  private discardIntent: 'close' | 'cancel-edit' = 'close';
  private lastProtocolTriggerEl: HTMLElement | null = null;
  private closeModalTimer?: ReturnType<typeof setTimeout>;

  readonly activeEmergencies = computed(() =>
    this.emergencies().filter((emergency) => emergency.status === 'Active' && !emergency.isArchived),
  );
  readonly archivedCount = computed(
    () => this.emergencies().filter((emergency) => Boolean(emergency.isArchived)).length,
  );
  readonly hasAnyHistoryOrArchived = computed(() =>
    this.emergencies().some(
      (emergency) => emergency.status === 'Completed' || Boolean(emergency.isArchived),
    ),
  );
  readonly completedEmergencies = computed(() => {
    const mode = this.archiveFilter();
    if (mode === 'archived') {
      return this.emergencies().filter((emergency) => Boolean(emergency.isArchived));
    }
    if (mode === 'all') {
      return this.emergencies().filter(
        (emergency) => emergency.status === 'Completed' || Boolean(emergency.isArchived),
      );
    }
    return this.emergencies().filter(
      (emergency) => emergency.status === 'Completed' && !emergency.isArchived,
    );
  });

  readonly availableEmergencyTypes = computed(() => {
    const types = new Set<string>();
    for (const emergency of this.completedEmergencies()) {
      const label = emergency.emergencyType?.trim() || 'Einsatzart nicht erfasst';
      types.add(label);
    }
    return Array.from(types).sort((a, b) => a.localeCompare(b, 'de'));
  });

  readonly hasActiveFilters = computed(
    () =>
      this.searchQuery().trim().length > 0 ||
      this.dateFilter() !== 'all' ||
      this.typeFilter() !== 'all' ||
      this.archiveFilter() !== 'active',
  );

  readonly filteredCompletedEmergencies = computed(() => {
    const query = this.searchQuery().trim().toLowerCase();
    const dateRange = this.dateFilter();
    const type = this.typeFilter();
    const now = new Date();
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

      if (type !== 'all') {
        const label = emergency.emergencyType?.trim() || 'Einsatzart nicht erfasst';
        if (label !== type) return false;
      }

      if (query) {
        const tf = this.getTimeframe(emergency);
        const haystack = [
          emergency.emergencyType || 'Einsatzart nicht erfasst',
          this.getLocationLabel(emergency),
          emergency.handlerName || 'Nicht zugewiesen',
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

  readonly totalFilteredCount = computed(() => this.filteredCompletedEmergencies().length);
  readonly totalPages = computed(() =>
    Math.max(1, Math.ceil(this.totalFilteredCount() / this.pageSize())),
  );
  readonly safeCurrentPage = computed(() =>
    Math.min(Math.max(1, this.currentPage()), this.totalPages()),
  );
  readonly pagedCompletedEmergencies = computed(() => {
    const start = (this.safeCurrentPage() - 1) * this.pageSize();
    return this.filteredCompletedEmergencies().slice(start, start + this.pageSize());
  });
  readonly pageRangeLabel = computed(() => {
    const total = this.totalFilteredCount();
    if (total === 0) return '0 Einträge';
    const start = (this.safeCurrentPage() - 1) * this.pageSize() + 1;
    const end = Math.min(start + this.pageSize() - 1, total);
    return `${start}–${end} von ${total}`;
  });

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

  onArchiveFilterChange(value: 'active' | 'archived' | 'all'): void {
    this.archiveFilter.set(value);
    this.currentPage.set(1);
  }

  resetFilters(): void {
    this.searchQuery.set('');
    this.dateFilter.set('all');
    this.typeFilter.set('all');
    this.archiveFilter.set('active');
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

  getLocationLabel(emergency: DashboardEmergency): string {
    if (emergency.address?.trim()) {
      return emergency.address;
    }

    return 'Adresse nicht erfasst';
  }

  getTimeframe(emergency: DashboardEmergency): {
    date: string;
    range: string;
    isOngoing: boolean;
  } {
    const start = new Date(emergency.startedAt);
    if (Number.isNaN(start.getTime())) {
      return { date: '–', range: '–', isOngoing: false };
    }

    const pad2 = (n: number): string => String(n).padStart(2, '0');
    const dateStr = `${pad2(start.getDate())}.${pad2(start.getMonth() + 1)}.${start.getFullYear()}`;
    const startTime = `${pad2(start.getHours())}:${pad2(start.getMinutes())}`;

    if (!emergency.endedAt) {
      return emergency.status === 'Active'
        ? { date: dateStr, range: `${startTime} – laufend`, isOngoing: true }
        : { date: dateStr, range: `${startTime} – –`, isOngoing: false };
    }

    const end = new Date(emergency.endedAt);
    if (Number.isNaN(end.getTime())) {
      return { date: dateStr, range: `${startTime} – –`, isOngoing: false };
    }

    const endTime = `${pad2(end.getHours())}:${pad2(end.getMinutes())}`;
    const sameDay =
      start.getFullYear() === end.getFullYear() &&
      start.getMonth() === end.getMonth() &&
      start.getDate() === end.getDate();

    const range = sameDay
      ? `${startTime} – ${endTime}`
      : `${startTime} – ${pad2(end.getDate())}.${pad2(end.getMonth() + 1)}. ${endTime}`;

    return { date: dateStr, range, isOngoing: false };
  }

  ngOnInit(): void {
    this.loadEmergencies();
    this.refreshInterval = setInterval(() => this.loadEmergencies(true), 15000);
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
  }

  private showNotice(
    notice: { kind: 'info' | 'error'; message: string; undoEmergency?: DashboardEmergency },
    durationMs = 6000,
  ): void {
    if (this.noticeTimer) {
      clearTimeout(this.noticeTimer);
    }
    this.actionNotice.set(notice);
    this.noticeTimer = setTimeout(() => {
      this.actionNotice.set(null);
      this.noticeTimer = undefined;
    }, durationMs);
  }

  dismissNotice(): void {
    if (this.noticeTimer) {
      clearTimeout(this.noticeTimer);
      this.noticeTimer = undefined;
    }
    this.actionNotice.set(null);
  }

  undoArchiveFromNotice(): void {
    const emergency = this.actionNotice()?.undoEmergency;
    if (!emergency) return;
    this.dismissNotice();
    this.unarchiveEmergency(emergency, new Event('click'));
  }

  @HostListener('window:keydown.escape')
  onEscapeKey(): void {
    if (document.querySelector('.alarm-overlay')) return;
    if (!this.selectedEmergency()) return;
    if (this.showDiscardConfirm()) {
      this.cancelDiscardProtocolChanges();
      return;
    }
    this.closeProtocolDialog();
  }

  loadEmergencies(silent = false): void {
    silent ? this.refreshing.set(true) : this.loading.set(true);

    this.dashboardService.getEmergencies().subscribe({
      next: (emergencies) => {
        this.emergencies.set(emergencies);
        const validIds = new Set(emergencies.map((e) => e.id));
        this.selectedIds.update((prev) => {
          const next = new Set<number>();
          for (const id of prev) {
            if (validIds.has(id)) next.add(id);
          }
          return next;
        });
        this.error.set('');
        this.loading.set(false);
        this.refreshing.set(false);
      },
      error: () => {
        this.error.set('Notrufe konnten nicht geladen werden.');
        this.loading.set(false);
        this.refreshing.set(false);
      },
    });
  }

  // ── Protokoll im Nachhinein aufrufen und bearbeiten (Issue 133) ──
  openProtocolDialog(emergency: DashboardEmergency, event?: Event): void {
    if (this.closeModalTimer) {
      clearTimeout(this.closeModalTimer);
      this.closeModalTimer = undefined;
    }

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
    this.isEditingProtocol.set(false);
    this.saveSuccess.set(false);
    this.discardIntent = 'close';

    this.emergencyService.getProtocolByEmergencyId(emergency.id).subscribe({
      next: (protocol) => {
        this.selectedProtocol.set(protocol);
        this.initialProtocolSnapshot = JSON.stringify(protocol);
        this.hasUnsavedChanges.set(false);
        this.loadingProtocol.set(false);
      },
      error: (err) => {
        console.error('Fehler beim Laden des Einsatzprotokolls', err);
        this.protocolLoadError.set('Das Einsatzprotokoll konnte nicht geladen werden.');
        this.loadingProtocol.set(false);
      },
    });
  }

  closeProtocolDialog(force = false): void {
    if (!this.selectedEmergency() || this.isClosingProtocolModal()) return;
    if (!force && this.hasUnsavedChanges()) {
      this.discardIntent = 'close';
      this.showDiscardConfirm.set(true);
      setTimeout(() => this.discardKeepBtn?.nativeElement?.focus(), 0);
      return;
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
      const focusTarget = triggerEl?.matches('tr')
        ? (triggerEl.querySelector<HTMLElement>('.incident-link, button') ?? triggerEl)
        : triggerEl;
      if (focusTarget?.isConnected) {
        focusTarget.focus();
      }
    }, ORIGIN_CLOSE_DURATION_MS);
  }

  startEditingProtocol(): void {
    if (!this.selectedProtocol() || this.loadingProtocol()) return;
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
  }

  dismissProtocolActionError(): void {
    this.protocolActionError.set('');
  }

  onProtocolChanged(updated: EmergencyProtocol): void {
    this.selectedProtocol.set(updated);
    this.protocolActionError.set('');
    this.showDiscardConfirm.set(false);
    this.hasUnsavedChanges.set(JSON.stringify(updated) !== this.initialProtocolSnapshot);
  }

  saveSelectedProtocol(): void {
    const proto = this.selectedProtocol();
    if (!proto) return;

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
        this.initialProtocolSnapshot = JSON.stringify(this.selectedProtocol());
        this.hasUnsavedChanges.set(false);
        this.showDiscardConfirm.set(false);
        this.isEditingProtocol.set(false);
        this.saveSuccess.set(true);
        setTimeout(() => this.saveSuccess.set(false), 3000);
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
    if (this.archivingRowId() === emergency.id || this.isArchivingProtocol()) return;

    const fromModal = !event && this.selectedEmergency()?.id === emergency.id;
    if (fromModal) {
      this.protocolActionError.set('');
      this.isArchivingProtocol.set(true);
    } else {
      this.archivingRowId.set(emergency.id);
    }

    this.dashboardService.archiveEmergency(emergency.id).subscribe({
      next: () => {
        const archivedAt = new Date().toISOString();
        this.emergencies.update((list) =>
          list.map((e) => (e.id === emergency.id ? { ...e, isArchived: true, archivedAt } : e)),
        );
        this.selectedIds.update((prev) => {
          if (!prev.has(emergency.id)) return prev;
          const next = new Set(prev);
          next.delete(emergency.id);
          return next;
        });

        if (fromModal) {
          this.isArchivingProtocol.set(false);
          this.hasUnsavedChanges.set(false);
          this.closeProtocolDialog(true);
        } else {
          this.archivingRowId.set(null);
          const updatedEmergency = { ...emergency, isArchived: true, archivedAt };
          if (this.selectedEmergency()?.id === emergency.id) {
            this.selectedEmergency.set(updatedEmergency);
          }
          this.showNotice(
            {
              kind: 'info',
              message: `Notfall #${emergency.id} wurde archiviert.`,
              undoEmergency: updatedEmergency,
            },
            7000,
          );
        }
      },
      error: (err) => {
        console.error('Fehler beim Archivieren des Notfalls', err);
        this.isArchivingProtocol.set(false);
        this.archivingRowId.set(null);
        if (fromModal) {
          this.protocolActionError.set('Der Notfall konnte nicht archiviert werden.');
        } else {
          this.showNotice(
            { kind: 'error', message: 'Der Notfall konnte nicht archiviert werden.' },
            8000,
          );
        }
      },
    });
  }

  unarchiveEmergency(emergency: DashboardEmergency, event?: Event): void {
    event?.stopPropagation();
    if (this.archivingRowId() === emergency.id || this.isArchivingProtocol()) return;

    const fromModal = !event && this.selectedEmergency()?.id === emergency.id;
    if (fromModal) {
      this.protocolActionError.set('');
      this.isArchivingProtocol.set(true);
    } else {
      this.archivingRowId.set(emergency.id);
    }

    this.dashboardService.unarchiveEmergency(emergency.id).subscribe({
      next: () => {
        this.emergencies.update((list) =>
          list.map((e) =>
            e.id === emergency.id ? { ...e, isArchived: false, archivedAt: null } : e,
          ),
        );
        this.isArchivingProtocol.set(false);
        this.archivingRowId.set(null);
        if (this.selectedEmergency()?.id === emergency.id) {
          this.selectedEmergency.set({ ...emergency, isArchived: false, archivedAt: null });
        }
        if (!fromModal) {
          this.showNotice(
            { kind: 'info', message: `Notfall #${emergency.id} wurde wiederhergestellt.` },
            4000,
          );
        }
      },
      error: (err) => {
        console.error('Fehler beim Wiederherstellen des Notfalls', err);
        this.isArchivingProtocol.set(false);
        this.archivingRowId.set(null);
        if (fromModal) {
          this.protocolActionError.set('Der Notfall konnte nicht wiederhergestellt werden.');
        } else {
          this.showNotice(
            { kind: 'error', message: 'Der Notfall konnte nicht wiederhergestellt werden.' },
            8000,
          );
        }
      },
    });
  }

  toggleArchiveSelectedEmergency(): void {
    const emergency = this.selectedEmergency();
    if (!emergency) return;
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
    if (selected.length === 0 || this.isBatchExporting()) return;

    this.isBatchExporting.set(true);
    this.batchExportError.set('');

    forkJoin(
      selected.map((emergency) =>
        this.emergencyService.getProtocolByEmergencyId(emergency.id).pipe(
          map((protocol) => ({ protocol, meta: this.getEmergencyMeta(emergency) })),
          catchError(() => of(null)),
        ),
      ),
    ).subscribe({
      next: async (results) => {
        const validItems = results.filter(
          (item): item is { protocol: EmergencyProtocol; meta: PdfExportMetadata } => item !== null,
        );
        if (validItems.length === 0) {
          this.batchExportError.set('Ausgewählte Protokolle konnten nicht geladen werden.');
          this.isBatchExporting.set(false);
          return;
        }
        try {
          await this.pdfExportService.exportMultipleProtocols(validItems);
          this.clearSelection();
        } catch (err) {
          console.error('Fehler beim Sammel-PDF-Export', err);
          this.batchExportError.set('PDF-Export fehlgeschlagen.');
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

  // ── PDF-Export des Einsatzprotokolls (Issue 97) ──
  exportEmergencyPdf(emergency: DashboardEmergency, event?: Event): void {
    event?.stopPropagation();
    if (this.exportingPdfId() === emergency.id) return;

    this.exportingPdfId.set(emergency.id);

    if (this.selectedEmergency()?.id === emergency.id && this.selectedProtocol()) {
      void this.pdfExportService
        .exportProtocol(this.selectedProtocol()!, this.getEmergencyMeta(emergency))
        .catch((err) => {
          console.error('Fehler beim Erzeugen des PDF-Exports', err);
          this.showNotice(
            { kind: 'error', message: 'PDF-Export fehlgeschlagen.' },
            6000,
          );
        })
        .finally(() => {
          if (this.exportingPdfId() === emergency.id) {
            this.exportingPdfId.set(null);
          }
        });
      return;
    }

    this.emergencyService.getProtocolByEmergencyId(emergency.id).subscribe({
      next: async (proto) => {
        try {
          await this.pdfExportService.exportProtocol(proto, this.getEmergencyMeta(emergency));
        } catch (err) {
          console.error('Fehler beim Erzeugen des PDF-Exports', err);
          this.showNotice(
            { kind: 'error', message: 'PDF-Export fehlgeschlagen.' },
            6000,
          );
        } finally {
          if (this.exportingPdfId() === emergency.id) {
            this.exportingPdfId.set(null);
          }
        }
      },
      error: (err) => {
        console.error('Fehler beim Abrufen des Protokolls für PDF-Export', err);
        if (this.exportingPdfId() === emergency.id) {
          this.exportingPdfId.set(null);
        }
        this.showNotice(
          { kind: 'error', message: 'Protokoll für den PDF-Export konnte nicht geladen werden.' },
          6000,
        );
      },
    });
  }

  getEmergencyMeta(emergency: DashboardEmergency): PdfExportMetadata {
    return {
      emergencyId: emergency.id,
      startedAt: emergency.startedAt,
      endedAt: emergency.endedAt,
      status: emergency.status === 'Active' ? 'Aktiv' : 'Beendet',
    };
  }

  get currentSelectedMeta(): PdfExportMetadata | null {
    const em = this.selectedEmergency();
    return em ? this.getEmergencyMeta(em) : null;
  }
}
