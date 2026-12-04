import {
  Component,
  OnInit,
  OnDestroy,
  AfterViewInit,
  inject,
  HostListener,
  ViewChild,
  ElementRef,
  effect,
  signal,
  ChangeDetectorRef,
} from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { Subscription } from 'rxjs';
import { DragDropModule, CdkDragDrop } from '@angular/cdk/drag-drop';
import { MatIcon } from '@angular/material/icon';
import { MatButton } from '@angular/material/button';
import { MatTooltipModule } from '@angular/material/tooltip';
import { MatDialog, MatDialogModule } from '@angular/material/dialog';
import { InstructionMenuService, Measure, Plan } from '../services/instruction-menu.service';
import {
  PreviewPlanDialog,
  PreviewPlanDialogData,
} from '../instruction-menu/dialogs/preview-plan-dialog/preview-plan-dialog';
import {
  PreviewMeasureDialog,
  PreviewMeasureDialogData,
} from '../instruction-menu/dialogs/preview-measure-dialog/preview-measure-dialog';
import { SignalingService } from '../services/signaling.service';
import {
  FlowStep,
  InstructionFlowService,
  RemovedStepEntry,
} from '../services/instruction-flow.service';
import { environment } from '../../environments/environment';
import { openDialogFromTrigger } from '../utils/dialog-origin.util';

export type FilterCategory = 'all' | 'plans' | 'measures';

export interface CatalogEntry {
  type: 'plan' | 'measure';
  item: Plan | Measure;
}

const TOP_PLANS_LIMIT = 4;
const TOP_MEASURES_LIMIT = 4;

const FEATURED_PLAN_PATTERNS: readonly RegExp[] = [
  /reanimation/i,
  /bewusstlos/i,
  /blutung/i,
  /ersticken/i,
];

const FEATURED_MEASURE_PATTERNS: readonly RegExp[] = [
  /herzdruckmassage/i,
  /stabile\s+seitenlage/i,
  /defibrillator|\baed\b/i,
  /blutung.*druck|wunde.*abdr/i,
  /druckverband/i,
];

@Component({
  selector: 'app-plan-selector',
  standalone: true,
  imports: [
    CommonModule,
    FormsModule,
    DragDropModule,
    MatIcon,
    MatButton,
    MatTooltipModule,
    MatDialogModule,
  ],
  templateUrl: './plan-selector.html',
  styleUrl: './plan-selector.scss',
})
export class PlanSelector implements OnInit, AfterViewInit, OnDestroy {
  @ViewChild('catalogSearchInput') catalogSearchInput?: ElementRef<HTMLInputElement>;
  @ViewChild('queueBody') queueBody?: ElementRef<HTMLElement>;

  // Persisted UI state across component lifecycles / tab switching
  private static savedSearchTerm = '';
  private static savedFilterCategory: FilterCategory = 'all';
  private static savedShowAllCatalog = false;

  private service = inject(InstructionMenuService);
  private dialog = inject(MatDialog);
  private signaling = inject(SignalingService);
  private cdr = inject(ChangeDetectorRef);
  readonly flow = inject(InstructionFlowService);
  private subscriptions = new Subscription();
  private dispatchTimer: ReturnType<typeof setTimeout> | null = null;
  private undoTimer: ReturnType<typeof setTimeout> | null = null;
  private navigationTimer: ReturnType<typeof setTimeout> | null = null;
  private confirmationTimer: ReturnType<typeof setTimeout> | null = null;
  private programmaticScrollTimer: ReturnType<typeof setTimeout> | null = null;
  private scrollRafId: number | null = null;
  private suppressScrollDetection = false;
  private undoPaused = false;
  private viewReady = false;
  private lastActiveUid: string | null = null;
  private lastCompletedCount = 0;
  private lastMobileUid: string | null = null;
  private readonly failedImageUids = new Set<string>();

  // Catalog Data from service
  allPlans: Plan[] = [];
  allMeasures: Measure[] = [];

  // Filtered catalog
  filteredPlans: Plan[] = [];
  filteredMeasures: Measure[] = [];

  // UI state
  searchTerm = PlanSelector.savedSearchTerm;
  filterCategory: FilterCategory = PlanSelector.savedFilterCategory;
  showAllCatalog = PlanSelector.savedShowAllCatalog;
  activeCatalogIndex = -1;
  showShortcutsHelp = false;
  readonly manuallyCollapsedUid = signal<string | null>(null);
  readonly isViewingOlderHistory = signal<boolean>(false);
  readonly hasHiddenHistory = signal<boolean>(false);
  readonly justConfirmedUid = signal<string | null>(null);
  readonly navigationAnnouncement = signal<string>('');

  // Feedback banner & independent surgical Undo stack
  dispatchNotice: string | null = null;
  dispatchError = false;
  dispatchNoticeAction: { label: string; callback: () => void } | null = null;
  remoteNavTimeoutDirection: 'prev' | 'next' | null = null;
  private undoStack: { label: string; entries: RemovedStepEntry[] }[] = [];
  private searchModifiedSinceUndo = false;
  navigationPendingDirection: 'prev' | 'next' | null = null;

  get undoAction(): { label: string; entries: RemovedStepEntry[] } | null {
    return this.undoStack.length ? this.undoStack[this.undoStack.length - 1] : null;
  }

  get undoStackCount(): number {
    return this.undoStack.length;
  }

  get navigationPending(): boolean {
    return this.navigationPendingDirection !== null;
  }

  get isCatalogLoading(): boolean {
    return typeof this.service.loading === 'function' ? this.service.loading() : false;
  }

  get hasCatalogLoadError(): boolean {
    return typeof this.service.loadError === 'function' ? this.service.loadError() : false;
  }

  get isUsingFallbackCatalog(): boolean {
    return typeof this.service.usingFallbackCatalog === 'function'
      ? this.service.usingFallbackCatalog()
      : false;
  }

  constructor() {
    effect(() => {
      const completedCount = this.flow.completedSteps().length;
      const activeUid = this.flow.currentStep()?.uid ?? null;
      const mobileUid = this.flow.currentUid();
      const didStepAdvanceOrChange =
        completedCount !== this.lastCompletedCount || mobileUid !== this.lastMobileUid;
      this.lastCompletedCount = completedCount;
      this.lastMobileUid = mobileUid;

      if (activeUid !== this.lastActiveUid) {
        this.lastActiveUid = activeUid;
        this.manuallyCollapsedUid.set(null);
      }

      if (didStepAdvanceOrChange) {
        this.remoteNavTimeoutDirection = null;
      }

      if (didStepAdvanceOrChange && this.navigationPendingDirection !== null) {
        const prevDir = this.navigationPendingDirection;
        this.navigationPendingDirection = null;
        if (this.navigationTimer) {
          clearTimeout(this.navigationTimer);
          this.navigationTimer = null;
        }
        this.triggerConfirmationFeedback(activeUid, prevDir);
        this.cdr.markForCheck();
      }

      if (completedCount <= 1 && this.isViewingOlderHistory()) {
        this.isViewingOlderHistory.set(false);
      }
      if (completedCount <= 1 && this.hasHiddenHistory()) {
        this.hasHiddenHistory.set(false);
      }

      if (this.viewReady && !this.isViewingOlderHistory()) {
        this.scheduleHistoryScroll();
      }
    });
  }

  ngOnInit(): void {
    this.service.fetchInitialData();
    this.signaling.connect(environment.signalingUrl, 'controlcenter');

    this.subscriptions.add(
      this.service.plans$.subscribe((plans) => {
        this.allPlans = plans || [];
        this.applyFilter();
      }),
    );

    this.subscriptions.add(
      this.service.availableMeasures$.subscribe((measures) => {
        this.allMeasures = measures || [];
        this.applyFilter();
      }),
    );
  }

  ngAfterViewInit(): void {
    this.viewReady = true;
    this.scheduleHistoryScroll('auto');
  }

  ngOnDestroy(): void {
    this.subscriptions.unsubscribe();
    if (this.dispatchTimer) clearTimeout(this.dispatchTimer);
    if (this.undoTimer) clearTimeout(this.undoTimer);
    if (this.navigationTimer) clearTimeout(this.navigationTimer);
    if (this.confirmationTimer) clearTimeout(this.confirmationTimer);
    if (this.programmaticScrollTimer) clearTimeout(this.programmaticScrollTimer);
    if (this.scrollRafId !== null && typeof cancelAnimationFrame === 'function') {
      cancelAnimationFrame(this.scrollRafId);
    }
  }

  reloadCatalog(): void {
    this.service.fetchInitialData();
    this.cdr.markForCheck();
  }

  @HostListener('window:beforeunload', ['$event'])
  onBeforeUnload(event: BeforeUnloadEvent): void {
    if (this.flow.canReachMobile && this.flow.hasSteps()) {
      event.preventDefault();
      event.returnValue = '';
    }
  }

  // ── Keyboard shortcuts ──────────────────────────────────────────────
  @HostListener('window:keydown', ['$event'])
  handleKeyboardEvent(event: KeyboardEvent): void {
    const inputEl = this.catalogSearchInput?.nativeElement;
    const isVisible = !!inputEl && inputEl.offsetParent !== null;
    if (!isVisible || this.dialog.openDialogs.length > 0) {
      return;
    }

    const target = event.target as HTMLElement | null;
    const tag = target?.tagName?.toLowerCase();
    const isSearchFocused = !!inputEl && target === inputEl;
    const isEditable =
      tag === 'input' ||
      tag === 'textarea' ||
      tag === 'select' ||
      !!target?.isContentEditable;

    if (isSearchFocused) {
      const entries = this.visibleCatalogEntries;
      if (event.key === 'ArrowDown') {
        event.preventDefault();
        if (entries.length > 0) {
          this.activeCatalogIndex =
            this.activeCatalogIndex < entries.length - 1 ? this.activeCatalogIndex + 1 : 0;
          this.cdr.markForCheck();
          this.scrollActiveCatalogOptionIntoView();
        }
        return;
      }
      if (event.key === 'ArrowUp') {
        event.preventDefault();
        if (entries.length > 0) {
          this.activeCatalogIndex =
            this.activeCatalogIndex > 0 ? this.activeCatalogIndex - 1 : entries.length - 1;
          this.cdr.markForCheck();
          this.scrollActiveCatalogOptionIntoView();
        }
        return;
      }
      if (event.key === 'Enter' && entries.length > 0) {
        event.preventDefault();
        const chosen = entries[this.activeCatalogIndex >= 0 ? this.activeCatalogIndex : 0];
        if (event.shiftKey) {
          if (chosen.type === 'plan') this.previewPlan(chosen.item as Plan);
          else this.previewMeasure(chosen.item as Measure);
        } else {
          this.addToQueue(chosen.type, chosen.item);
        }
        return;
      }
      if (event.key === 'Escape') {
        event.preventDefault();
        if (this.searchTerm) {
          this.clearSearch();
        } else {
          this.activeCatalogIndex = -1;
          inputEl.blur();
          this.cdr.markForCheck();
        }
        return;
      }
    }

    if (!isEditable && event.key === '/' && !event.ctrlKey && !event.metaKey && !event.altKey) {
      event.preventDefault();
      inputEl.focus();
      inputEl.select();
      return;
    }

    if (event.key === 'Escape') {
      if (this.showShortcutsHelp) {
        event.preventDefault();
        this.showShortcutsHelp = false;
        this.cdr.markForCheck();
        return;
      }
      if (this.searchTerm) {
        event.preventDefault();
        this.clearSearch();
        return;
      }
      if (this.dispatchNotice) {
        event.preventDefault();
        this.dismissNotice();
        return;
      }
    }

    if (
      (!isEditable || (isSearchFocused && !this.searchModifiedSinceUndo)) &&
      this.undoAction &&
      (event.ctrlKey || event.metaKey) &&
      !event.shiftKey &&
      !event.altKey &&
      event.key.toLowerCase() === 'z'
    ) {
      event.preventDefault();
      this.undoLastRemoval();
      return;
    }

    if (!isEditable && (event.ctrlKey || event.metaKey) && event.shiftKey && !event.altKey) {
      if (event.key === 'ArrowLeft') {
        event.preventDefault();
        this.previousMobileInstruction();
      } else if (event.key === 'ArrowRight') {
        event.preventDefault();
        this.advanceMobileInstruction();
      }
    }
  }

  private scrollActiveCatalogOptionIntoView(): void {
    if (this.activeCatalogIndex < 0 || typeof document === 'undefined') return;
    const run = () => {
      document
        .getElementById(`catalog-opt-${this.activeCatalogIndex}`)
        ?.scrollIntoView?.({ block: 'nearest' });
    };
    if (typeof requestAnimationFrame === 'function') {
      requestAnimationFrame(run);
    } else {
      run();
    }
  }

  private syncSavedState(): void {
    PlanSelector.savedSearchTerm = this.searchTerm;
    PlanSelector.savedFilterCategory = this.filterCategory;
    PlanSelector.savedShowAllCatalog = this.showAllCatalog;
  }

  // ── Filtering (Search indexes name, description and assigned tags) ──
  applyFilter(): void {
    if (this.searchTerm !== PlanSelector.savedSearchTerm) {
      this.searchModifiedSinceUndo = true;
    }
    this.syncSavedState();
    const term = this.searchTerm.toLowerCase().trim();

    if (!term) {
      if (this.showAllCatalog) {
        this.filteredPlans = [...this.allPlans];
        this.filteredMeasures = [...this.allMeasures];
      } else {
        this.filteredPlans = this.selectFeatured(
          this.allPlans,
          FEATURED_PLAN_PATTERNS,
          TOP_PLANS_LIMIT,
        );
        this.filteredMeasures = this.selectFeatured(
          this.allMeasures,
          FEATURED_MEASURE_PATTERNS,
          TOP_MEASURES_LIMIT,
        );
      }
      this.activeCatalogIndex = -1;
      this.cdr.markForCheck();
      return;
    }

    this.filteredPlans = this.allPlans.filter(
      (p) =>
        p.name.toLowerCase().includes(term) ||
        p.tags?.some((t) => t.toLowerCase().includes(term)) ||
        p.measures?.some(
          (m) =>
            m.name.toLowerCase().includes(term) ||
            m.tags?.some((t) => t.toLowerCase().includes(term)),
        ),
    );

    this.filteredMeasures = this.allMeasures.filter(
      (m) =>
        m.name.toLowerCase().includes(term) ||
        m.description?.toLowerCase().includes(term) ||
        m.tags?.some((t) => t.toLowerCase().includes(term)),
    );
    const totalMatches = this.visibleCatalogEntries.length;
    this.activeCatalogIndex = totalMatches > 0 ? 0 : -1;
    this.cdr.markForCheck();
  }

  get visibleCatalogEntries(): CatalogEntry[] {
    const entries: CatalogEntry[] = [];
    if (this.filterCategory === 'all' || this.filterCategory === 'plans') {
      for (const p of this.filteredPlans) entries.push({ type: 'plan', item: p });
    }
    if (this.filterCategory === 'all' || this.filterCategory === 'measures') {
      for (const m of this.filteredMeasures) entries.push({ type: 'measure', item: m });
    }
    return entries;
  }

  isCatalogKeyboardActive(type: 'plan' | 'measure', id: number): boolean {
    if (this.activeCatalogIndex < 0) return false;
    const entry = this.visibleCatalogEntries[this.activeCatalogIndex];
    return !!entry && entry.type === type && entry.item.id === id;
  }

  get catalogStatsText(): string {
    if (this.filterCategory === 'plans') {
      if (!this.isSearching && !this.showAllCatalog && this.hiddenPlansCount > 0) {
        return `${this.filteredPlans.length} von ${this.allPlans.length} Plänen`;
      }
      return `${this.filteredPlans.length} ${this.filteredPlans.length === 1 ? 'Einsatzplan' : 'Einsatzpläne'}`;
    }
    if (this.filterCategory === 'measures') {
      if (!this.isSearching && !this.showAllCatalog && this.hiddenMeasuresCount > 0) {
        return `${this.filteredMeasures.length} von ${this.allMeasures.length} Maßnahmen`;
      }
      return `${this.filteredMeasures.length} ${this.filteredMeasures.length === 1 ? 'Sofortmaßnahme' : 'Sofortmaßnahmen'}`;
    }
    if (!this.isSearching && !this.showAllCatalog && this.hiddenCatalogCount > 0) {
      return `${this.visibleCatalogCount} von ${this.totalCatalogCount} sichtbar`;
    }
    return `${this.visibleCatalogCount} ${this.visibleCatalogCount === 1 ? 'Eintrag' : 'Einträge'}`;
  }

  private selectFeatured<T extends { name: string }>(
    items: T[],
    patterns: readonly RegExp[],
    limit: number,
  ): T[] {
    if (items.length <= limit) return [...items];

    const selected: T[] = [];
    const selectedSet = new Set<T>();

    for (const pattern of patterns) {
      if (selected.length >= limit) break;
      const match = items.find((item) => !selectedSet.has(item) && pattern.test(item.name));
      if (match) {
        selected.push(match);
        selectedSet.add(match);
      }
    }

    for (const item of items) {
      if (selected.length >= limit) break;
      if (!selectedSet.has(item)) {
        selected.push(item);
        selectedSet.add(item);
      }
    }

    return selected;
  }

  get isSearching(): boolean {
    return this.searchTerm.trim().length > 0;
  }

  get hiddenPlansCount(): number {
    return this.isSearching || this.showAllCatalog
      ? 0
      : Math.max(0, this.allPlans.length - this.filteredPlans.length);
  }

  get hiddenMeasuresCount(): number {
    return this.isSearching || this.showAllCatalog
      ? 0
      : Math.max(0, this.allMeasures.length - this.filteredMeasures.length);
  }

  get hiddenCatalogCount(): number {
    if (this.filterCategory === 'plans') return this.hiddenPlansCount;
    if (this.filterCategory === 'measures') return this.hiddenMeasuresCount;
    return this.hiddenPlansCount + this.hiddenMeasuresCount;
  }

  get totalCatalogCount(): number {
    return this.allPlans.length + this.allMeasures.length;
  }

  get visibleCatalogCount(): number {
    return this.filteredPlans.length + this.filteredMeasures.length;
  }

  get displayedCatalogCount(): number {
    if (this.filterCategory === 'plans') return this.filteredPlans.length;
    if (this.filterCategory === 'measures') return this.filteredMeasures.length;
    return this.filteredPlans.length + this.filteredMeasures.length;
  }

  get hasFeaturedOverflow(): boolean {
    return this.allPlans.length > TOP_PLANS_LIMIT || this.allMeasures.length > TOP_MEASURES_LIMIT;
  }

  get featuredCatalogCount(): number {
    return (
      Math.min(this.allPlans.length, TOP_PLANS_LIMIT) +
      Math.min(this.allMeasures.length, TOP_MEASURES_LIMIT)
    );
  }

  get canCollapseCatalog(): boolean {
    return (
      !this.isSearching &&
      this.showAllCatalog &&
      this.hasFeaturedOverflow
    );
  }

  setScope(showAll: boolean): void {
    this.showAllCatalog = showAll;
    this.applyFilter();
  }

  selectFeaturedFilter(): void {
    this.filterCategory = 'all';
    this.showAllCatalog = false;
    this.applyFilter();
  }

  selectAllFilter(): void {
    this.filterCategory = 'all';
    this.showAllCatalog = true;
    this.applyFilter();
  }

  toggleShowAllCatalog(): void {
    this.showAllCatalog = !this.showAllCatalog;
    this.applyFilter();
  }

  focusSearch(): void {
    const inputEl = this.catalogSearchInput?.nativeElement;
    if (!inputEl) return;
    inputEl.focus();
    inputEl.select();
  }

  setFilterCategory(cat: FilterCategory): void {
    this.filterCategory = cat;
    this.applyFilter();
  }

  toggleCategoryFilter(cat: 'plans' | 'measures'): void {
    this.filterCategory = this.filterCategory === cat ? 'all' : cat;
    this.applyFilter();
  }

  clearSearch(): void {
    this.searchTerm = '';
    this.applyFilter();
  }

  toggleShortcutsHelp(): void {
    this.showShortcutsHelp = !this.showShortcutsHelp;
    this.cdr.markForCheck();
  }

  // ── Live-Warteschlange ──────────────────────────────────────────────
  /** Jede hinzugefügte Maßnahme / jeder Plan geht sofort an den Ersthelfer. */
  addToQueue(
    type: 'plan' | 'measure',
    rawItem: Plan | Measure,
    event?: Event,
    index?: number,
  ): void {
    event?.stopPropagation();
    const hadPendingBefore = this.flow.pendingSteps().length > 0;
    let added: FlowStep[] = [];

    if (type === 'plan') {
      const plan = rawItem as Plan;
      if (!plan.measures?.length) {
        this.showDispatchNotice(`Der Plan „${plan.name}“ enthält keine Maßnahmen.`, true);
        return;
      }
      added = this.flow.addPlan(plan, index);
    } else {
      added = this.flow.addMeasure(rawItem as Measure, index);
    }

    if (index === undefined && hadPendingBefore && added.length > 0) {
      const startPos =
        this.flow.completedSteps().length + this.flow.pendingSteps().length - added.length + 1;
      const uids = added.map((s) => s.uid);
      this.showDispatchNotice(`„${rawItem.name}“ auf Platz ${startPos} eingereiht.`, false, {
        label: 'Sofort aktivieren',
        callback: () => this.flow.promoteStepsToFront(uids),
      });
    }
  }

  promoteQueueStepToTop(step: FlowStep, event?: Event): void {
    event?.stopPropagation();
    this.flow.promoteStepsToFront([step.uid]);
    this.dismissNotice();
  }

  removeFromQueue(step: FlowStep, event?: Event): void {
    event?.stopPropagation();
    const list = this.flow.pendingSteps();
    const idx = list.findIndex((s) => s.uid === step.uid);
    if (idx === -1) return;
    this.flow.removePending(step.uid);
    this.showUndoToast(`„${step.name}“ entfernt.`, [{ step, index: idx }]);
  }

  removePlanGroup(step: FlowStep, event?: Event): void {
    event?.stopPropagation();
    if (!step.planInstanceId) return;
    const entries: RemovedStepEntry[] = [];
    this.flow.pendingSteps().forEach((s, index) => {
      if (s.planInstanceId === step.planInstanceId) {
        entries.push({ step: s, index });
      }
    });
    if (entries.length === 0) return;
    this.flow.removePlanInstance(step.planInstanceId);
    this.showUndoToast(`Einsatzplan „${step.planName}“ entfernt.`, entries);
  }

  clearQueue(): void {
    const entries: RemovedStepEntry[] = this.flow
      .pendingSteps()
      .map((step, index) => ({ step, index }));
    if (entries.length === 0) return;
    this.flow.clearPending();
    const label =
      entries.length === 1
        ? '1 offenen Schritt entfernt.'
        : `${entries.length} offene Schritte entfernt.`;
    this.showUndoToast(label, entries);
  }

  undoLastRemoval(): void {
    const current = this.undoStack.pop();
    if (!current) return;
    if (this.undoStack.length > 0) {
      this.undoPaused = false;
      this.startUndoTimer();
    } else {
      this.dismissUndoToast();
    }
    this.flow.reinsertRemovedSteps(current.entries);
    this.cdr.markForCheck();
  }

  pauseUndoTimer(): void {
    if (!this.undoAction || this.undoPaused) return;
    this.undoPaused = true;
    if (this.undoTimer) {
      clearTimeout(this.undoTimer);
      this.undoTimer = null;
    }
    this.cdr.markForCheck();
  }

  resumeUndoTimer(): void {
    if (!this.undoAction || !this.undoPaused) return;
    this.undoPaused = false;
    this.startUndoTimer();
    this.cdr.markForCheck();
  }

  dismissUndoToast(): void {
    this.undoStack = [];
    this.undoPaused = false;
    if (this.undoTimer) {
      clearTimeout(this.undoTimer);
      this.undoTimer = null;
    }
    this.cdr.markForCheck();
  }

  private showUndoToast(label: string, entries: RemovedStepEntry[]): void {
    this.undoStack.push({ label, entries });
    if (this.undoStack.length > 10) {
      this.undoStack.shift();
    }
    this.searchModifiedSinceUndo = false;
    this.undoPaused = false;
    this.startUndoTimer();
    this.cdr.markForCheck();
  }

  private startUndoTimer(): void {
    if (this.undoTimer) clearTimeout(this.undoTimer);
    this.undoTimer = setTimeout(() => {
      this.undoStack = [];
      this.undoPaused = false;
      this.undoTimer = null;
      this.cdr.markForCheck();
    }, 6000);
  }

  moveQueueStep(index: number, delta: -1 | 1, event?: Event): void {
    event?.stopPropagation();
    this.flow.movePending(index, index + delta);
  }

  onQueueDrop(event: CdkDragDrop<FlowStep[]>): void {
    if (event.previousContainer === event.container) {
      this.flow.movePending(event.previousIndex, event.currentIndex);
      return;
    }

    // Aus dem Katalog in die Warteschlange gezogen -> sofort an den Ersthelfer übergeben
    const rawData = event.item.data;
    if (!rawData) return;
    const type: 'plan' | 'measure' = rawData.measures !== undefined ? 'plan' : 'measure';
    this.addToQueue(type, rawData, undefined, event.currentIndex);
  }

  isCurrent(step: FlowStep): boolean {
    return this.flow.currentStep()?.uid === step.uid;
  }

  isStepExpanded(step: FlowStep): boolean {
    return this.isCurrent(step) && this.manuallyCollapsedUid() !== step.uid;
  }

  toggleActiveStepExpanded(step: FlowStep, event?: Event): void {
    event?.stopPropagation();
    if (!this.isCurrent(step)) return;
    this.manuallyCollapsedUid.set(this.manuallyCollapsedUid() === step.uid ? null : step.uid);
  }

  hasVisibleImage(step: FlowStep): boolean {
    return !!step.imageUrl && !this.failedImageUids.has(step.uid);
  }

  onStepImageError(uid: string): void {
    this.failedImageUids.add(uid);
  }

  /** Ob ein Schritt die erste Zeile seiner Plan-Gruppe in der offenen Liste ist */
  isPlanGroupStart(index: number): boolean {
    const list = this.flow.pendingSteps();
    const step = list[index];
    if (!step?.planInstanceId) return false;
    return list[index - 1]?.planInstanceId !== step.planInstanceId;
  }

  countInQueue(type: 'plan' | 'measure', id: number): number {
    return this.countOpenInQueue(type, id) + this.countCompletedInQueue(type, id);
  }

  countOpenInQueue(type: 'plan' | 'measure', id: number): number {
    const pending = this.flow.pendingSteps();
    if (type === 'measure') {
      return pending.filter((s) => !s.planInstanceId && s.measureId === id).length;
    }
    return new Set(pending.filter((s) => s.planId === id).map((s) => s.planInstanceId)).size;
  }

  countCompletedInQueue(type: 'plan' | 'measure', id: number): number {
    const openPlanIds = new Set(
      this.flow.pendingSteps().map((s) => s.planInstanceId).filter(Boolean),
    );
    const completed = this.flow.completedSteps();
    if (type === 'measure') {
      return completed.filter((s) => !s.planInstanceId && s.measureId === id).length;
    }
    return new Set(
      completed
        .filter((s) => s.planId === id && s.planInstanceId && !openPlanIds.has(s.planInstanceId))
        .map((s) => s.planInstanceId),
    ).size;
  }

  get progressPercent(): number {
    const total = this.flow.totalSteps();
    if (total === 0) return 0;
    return Math.round((this.flow.completedSteps().length / total) * 100);
  }

  formatTime(iso?: string): string {
    if (!iso) return '–';
    const d = new Date(iso);
    if (isNaN(d.getTime())) return '–';
    return d.toLocaleTimeString('de-AT', { hour: '2-digit', minute: '2-digit', second: '2-digit' });
  }

  // ── Full Preview Dialogs ────────────────────────────────────────────
  previewPlan(plan: Plan, event?: Event): void {
    event?.stopPropagation();
    const data: PreviewPlanDialogData = {
      plan,
      isSelected: this.countOpenInQueue('plan', plan.id) > 0,
      onDispatch: () => this.addToQueue('plan', plan),
      actionLabel: 'Einsatzplan übergeben',
    };
    openDialogFromTrigger(
      this.dialog,
      PreviewPlanDialog,
      {
        width: '650px',
        panelClass: 'preview-plan-dialog',
        data,
      },
      event,
    );
  }

  previewMeasure(measure: Measure, event?: Event): void {
    event?.stopPropagation();
    const data: PreviewMeasureDialogData = {
      measure,
      isSelected: this.countOpenInQueue('measure', measure.id) > 0,
      toggleSelection: () => this.addToQueue('measure', measure),
      actionLabel: 'Sofort übergeben',
      closeOnAction: true,
    };
    openDialogFromTrigger(
      this.dialog,
      PreviewMeasureDialog,
      {
        width: '550px',
        panelClass: 'preview-measure-dialog',
        data,
      },
      event,
    );
  }

  // ── Fernsteuerung (#161) ────────────────────────────────────────────
  get canGoPreviousInstruction(): boolean {
    return this.flow.canReachMobile && this.flow.canGoPrevious() && !this.navigationPending;
  }

  get canAdvanceInstruction(): boolean {
    return this.flow.canReachMobile && !!this.flow.currentStep() && !this.navigationPending;
  }

  get previousTooltip(): string {
    if (!this.flow.canReachMobile) return 'Nicht mit Ersthelfer-Handy verbunden';
    if (!this.flow.canGoPrevious()) return 'Bereits am ersten Schritt';
    return 'Vorheriger Schritt beim Ersthelfer (Strg+Umschalt+←)';
  }

  get advanceTooltip(): string {
    if (!this.flow.canReachMobile) return 'Nicht mit Ersthelfer-Handy verbunden';
    if (!this.flow.currentStep()) return 'Alle Schritte erledigt';
    return 'Nächster Schritt beim Ersthelfer (Strg+Umschalt+→)';
  }

  previousMobileInstruction(): void {
    if (!this.canGoPreviousInstruction) return;
    this.startNavigationPending('prev');
    this.flow.requestPrevious();
  }

  advanceMobileInstruction(): void {
    if (!this.canAdvanceInstruction) return;
    this.startNavigationPending('next');
    this.flow.requestAdvance();
  }

  retryRemoteNavigation(): void {
    const dir = this.remoteNavTimeoutDirection;
    this.remoteNavTimeoutDirection = null;
    if (dir === 'prev') {
      this.previousMobileInstruction();
    } else if (dir === 'next') {
      this.advanceMobileInstruction();
    }
  }

  dismissRemoteNavTimeout(): void {
    this.remoteNavTimeoutDirection = null;
    this.cdr.markForCheck();
  }

  private triggerConfirmationFeedback(activeUid: string | null, dir: 'prev' | 'next'): void {
    const activeName = this.flow.currentStep()?.name;
    this.navigationAnnouncement.set(
      activeName
        ? `${dir === 'next' ? 'Nächster' : 'Vorheriger'} Schritt bestätigt: ${activeName}`
        : 'Alle übergebenen Schritte bestätigt.',
    );
    if (!activeUid) return;
    this.justConfirmedUid.set(activeUid);
    if (this.confirmationTimer) clearTimeout(this.confirmationTimer);
    this.confirmationTimer = setTimeout(() => {
      this.justConfirmedUid.set(null);
      this.confirmationTimer = null;
    }, 900);
  }

  private startNavigationPending(dir: 'prev' | 'next'): void {
    this.remoteNavTimeoutDirection = null;
    this.navigationPendingDirection = dir;
    this.cdr.markForCheck();
    if (this.navigationTimer) clearTimeout(this.navigationTimer);
    this.navigationTimer = setTimeout(() => {
      if (this.navigationPendingDirection !== null) {
        this.remoteNavTimeoutDirection = this.navigationPendingDirection;
        this.navigationPendingDirection = null;
        this.navigationTimer = null;
        this.cdr.markForCheck();
      }
    }, 2200);
  }

  // ── Verlauf-Scrollpositionierung (#162) ─────────────────────────────
  scheduleHistoryScroll(forceBehavior?: ScrollBehavior): void {
    if (typeof requestAnimationFrame !== 'function') {
      this.alignHistoryScroll(forceBehavior);
      return;
    }
    if (this.scrollRafId !== null && typeof cancelAnimationFrame === 'function') {
      cancelAnimationFrame(this.scrollRafId);
    }
    this.scrollRafId = requestAnimationFrame(() => {
      this.scrollRafId = null;
      this.alignHistoryScroll(forceBehavior);
    });
  }

  private beginProgrammaticScroll(): void {
    this.suppressScrollDetection = true;
    if (this.programmaticScrollTimer) clearTimeout(this.programmaticScrollTimer);
    this.programmaticScrollTimer = setTimeout(() => {
      this.suppressScrollDetection = false;
      this.programmaticScrollTimer = null;
    }, 450);
  }

  private computeLastCompletedScrollTop(body: HTMLElement): number {
    const lastCompleted = body.querySelector<HTMLElement>('[data-last-completed="true"]');
    if (!lastCompleted) {
      this.hasHiddenHistory.set(false);
      return 0;
    }

    const stickyHeader = body.querySelector<HTMLElement>('.history-sticky');
    const stickyHeight = stickyHeader ? stickyHeader.offsetHeight : 0;
    const stickyGap = 8;
    const stickyOffset = stickyHeight + stickyGap;
    const historyBottomPad = 6;
    const anchorHeight = Math.ceil(stickyOffset + lastCompleted.offsetHeight + historyBottomPad);
    body.style.setProperty('--history-anchor-height', `${anchorHeight}px`);

    const bodyRect = body.getBoundingClientRect();
    const itemRect = lastCompleted.getBoundingClientRect();
    return Math.max(0, Math.round(body.scrollTop + (itemRect.top - bodyRect.top) - stickyOffset));
  }

  onActiveStepImageLoad(): void {
    if (!this.isViewingOlderHistory()) {
      this.scheduleHistoryScroll('auto');
    }
  }

  alignHistoryScroll(forceBehavior?: ScrollBehavior): void {
    const body = this.queueBody?.nativeElement;
    if (!body) return;

    this.isViewingOlderHistory.set(false);

    const reducedMotion =
      typeof window !== 'undefined' &&
      window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    const behavior: ScrollBehavior = forceBehavior ?? (reducedMotion ? 'auto' : 'smooth');

    if (this.flow.completedSteps().length <= 1) {
      this.hasHiddenHistory.set(false);
      this.beginProgrammaticScroll();
      body.scrollTo({ top: 0, behavior });
      return;
    }

    const targetTop = this.computeLastCompletedScrollTop(body);
    const maxScrollTop = Math.max(0, body.scrollHeight - body.clientHeight);
    this.hasHiddenHistory.set(Math.min(targetTop, maxScrollTop) > 12);
    this.beginProgrammaticScroll();
    body.scrollTo({ top: targetTop, behavior });
  }

  onQueueScroll(): void {
    if (this.suppressScrollDetection) return;
    const body = this.queueBody?.nativeElement;
    if (!body || this.flow.completedSteps().length <= 1) {
      if (this.isViewingOlderHistory()) this.isViewingOlderHistory.set(false);
      if (this.hasHiddenHistory()) this.hasHiddenHistory.set(false);
      return;
    }
    const anchorTop = this.computeLastCompletedScrollTop(body);
    const maxScrollTop = Math.max(0, body.scrollHeight - body.clientHeight);
    const effectiveAnchor = Math.min(anchorTop, maxScrollTop);
    const hidden = effectiveAnchor > 12;
    if (hidden !== this.hasHiddenHistory()) {
      this.hasHiddenHistory.set(hidden);
    }
    const viewingOlder = hidden && body.scrollTop < effectiveAnchor - 12;
    if (viewingOlder !== this.isViewingOlderHistory()) {
      this.isViewingOlderHistory.set(viewingOlder);
    }
  }

  toggleHistoryScrollPosition(): void {
    if (this.isViewingOlderHistory()) {
      this.alignHistoryScroll();
      return;
    }
    this.isViewingOlderHistory.set(true);
    this.scrollHistoryToTop();
  }

  scrollHistoryToTop(): void {
    const body = this.queueBody?.nativeElement;
    if (!body) return;
    const reducedMotion =
      typeof window !== 'undefined' &&
      window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    this.beginProgrammaticScroll();
    body.scrollTo({ top: 0, behavior: reducedMotion ? 'auto' : 'smooth' });
  }

  runDispatchNoticeAction(): void {
    const action = this.dispatchNoticeAction;
    if (!action) return;
    this.dismissNotice();
    action.callback();
  }

  dismissNotice(): void {
    this.dispatchNotice = null;
    this.dispatchNoticeAction = null;
    if (this.dispatchTimer) {
      clearTimeout(this.dispatchTimer);
      this.dispatchTimer = null;
    }
    this.cdr.markForCheck();
  }

  private showDispatchNotice(
    msg: string,
    isError = false,
    action: { label: string; callback: () => void } | null = null,
  ): void {
    this.dispatchNotice = msg;
    this.dispatchError = isError;
    this.dispatchNoticeAction = action;

    if (this.dispatchTimer) clearTimeout(this.dispatchTimer);
    this.dispatchTimer = setTimeout(() => {
      this.dispatchNotice = null;
      this.dispatchTimer = null;
      this.cdr.markForCheck();
    }, 6000);
    this.cdr.markForCheck();
  }
}
