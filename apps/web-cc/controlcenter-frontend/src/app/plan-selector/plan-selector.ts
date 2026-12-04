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
import { PreviewPlanDialog } from '../instruction-menu/dialogs/preview-plan-dialog/preview-plan-dialog';
import { PreviewMeasureDialog } from '../instruction-menu/dialogs/preview-measure-dialog/preview-measure-dialog';
import { SignalingService } from '../services/signaling.service';
import { FlowStep, InstructionFlowService } from '../services/instruction-flow.service';
import { environment } from '../../environments/environment';
import { openDialogFromTrigger } from '../utils/dialog-origin.util';

export type FilterCategory = 'all' | 'plans' | 'measures';

const TOP_PLANS_LIMIT = 4;
const TOP_MEASURES_LIMIT = 5;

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

  private service = inject(InstructionMenuService);
  private dialog = inject(MatDialog);
  private signaling = inject(SignalingService);
  private cdr = inject(ChangeDetectorRef);
  readonly flow = inject(InstructionFlowService);
  private subscriptions = new Subscription();
  private dispatchTimer: ReturnType<typeof setTimeout> | null = null;
  private navigationTimer: ReturnType<typeof setTimeout> | null = null;
  private catalogLoadTimer: ReturnType<typeof setTimeout> | null = null;
  private programmaticScrollTimer: ReturnType<typeof setTimeout> | null = null;
  private scrollRafId: number | null = null;
  private suppressScrollDetection = false;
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
  showAllCatalog = false;
  catalogLoading = true;
  readonly manuallyCollapsedUid = signal<string | null>(null);
  readonly isViewingOlderHistory = signal<boolean>(false);

  // Feedback banner
  dispatchNotice: string | null = null;
  dispatchError = false;
  undoPendingSnapshot: FlowStep[] | null = null;
  navigationPendingDirection: 'prev' | 'next' | null = null;

  get navigationPending(): boolean {
    return this.navigationPendingDirection !== null;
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

      if (didStepAdvanceOrChange && this.navigationPendingDirection !== null) {
        this.navigationPendingDirection = null;
        if (this.navigationTimer) {
          clearTimeout(this.navigationTimer);
          this.navigationTimer = null;
        }
        this.cdr.markForCheck();
      }

      if (completedCount <= 1 && this.isViewingOlderHistory()) {
        this.isViewingOlderHistory.set(false);
      }

      if (this.viewReady && !this.isViewingOlderHistory()) {
        this.scheduleHistoryScroll();
      }
    });
  }

  ngOnInit(): void {
    this.startCatalogLoadTimer();
    this.service.fetchInitialData();
    this.signaling.connect(environment.signalingUrl, 'controlcenter');

    this.subscriptions.add(
      this.service.plans$.subscribe((plans) => {
        this.allPlans = plans || [];
        this.markCatalogLoadedIfReady();
        this.applyFilter();
      }),
    );

    this.subscriptions.add(
      this.service.availableMeasures$.subscribe((measures) => {
        this.allMeasures = measures || [];
        this.markCatalogLoadedIfReady();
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
    if (this.navigationTimer) clearTimeout(this.navigationTimer);
    if (this.catalogLoadTimer) clearTimeout(this.catalogLoadTimer);
    if (this.programmaticScrollTimer) clearTimeout(this.programmaticScrollTimer);
    if (this.scrollRafId !== null && typeof cancelAnimationFrame === 'function') {
      cancelAnimationFrame(this.scrollRafId);
    }
  }

  private startCatalogLoadTimer(): void {
    if (this.catalogLoadTimer) clearTimeout(this.catalogLoadTimer);
    this.catalogLoadTimer = setTimeout(() => {
      this.catalogLoading = false;
      this.catalogLoadTimer = null;
      this.cdr.markForCheck();
    }, 1200);
  }

  private markCatalogLoadedIfReady(): void {
    if (this.allPlans.length > 0 || this.allMeasures.length > 0) {
      this.catalogLoading = false;
      if (this.catalogLoadTimer) {
        clearTimeout(this.catalogLoadTimer);
        this.catalogLoadTimer = null;
      }
    }
  }

  reloadCatalog(): void {
    this.catalogLoading = true;
    this.startCatalogLoadTimer();
    this.service.fetchInitialData();
    this.cdr.markForCheck();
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
    const isEditable =
      tag === 'input' ||
      tag === 'textarea' ||
      tag === 'select' ||
      !!target?.isContentEditable;

    if (!isEditable && event.key === '/' && !event.ctrlKey && !event.metaKey && !event.altKey) {
      event.preventDefault();
      inputEl.focus();
      inputEl.select();
    } else if (event.key === 'Escape' && this.searchTerm) {
      event.preventDefault();
      this.clearSearch();
    } else if (!isEditable && event.altKey && !event.ctrlKey && !event.metaKey) {
      if (event.key === 'ArrowLeft') {
        event.preventDefault();
        this.previousMobileInstruction();
      } else if (event.key === 'ArrowRight') {
        event.preventDefault();
        this.advanceMobileInstruction();
      }
    }
  }

  private syncSavedState(): void {
    PlanSelector.savedSearchTerm = this.searchTerm;
    PlanSelector.savedFilterCategory = this.filterCategory;
  }

  // ── Filtering (Search indexes name, description and assigned tags) ──
  applyFilter(): void {
    this.syncSavedState();
    const term = this.searchTerm.toLowerCase().trim();

    if (!term) {
      if (this.showAllCatalog) {
        this.filteredPlans = [...this.allPlans];
        this.filteredMeasures = [...this.allMeasures];
      } else {
        this.filteredPlans = this.selectFeatured(this.allPlans, FEATURED_PLAN_PATTERNS, TOP_PLANS_LIMIT);
        this.filteredMeasures = this.selectFeatured(
          this.allMeasures,
          FEATURED_MEASURE_PATTERNS,
          TOP_MEASURES_LIMIT,
        );
      }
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
    this.cdr.markForCheck();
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

  get canCollapseCatalog(): boolean {
    return (
      !this.isSearching &&
      this.showAllCatalog &&
      (this.allPlans.length > TOP_PLANS_LIMIT || this.allMeasures.length > TOP_MEASURES_LIMIT)
    );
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
    this.syncSavedState();
    this.cdr.markForCheck();
  }

  clearSearch(): void {
    this.searchTerm = '';
    this.applyFilter();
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

    if (type === 'plan') {
      const plan = rawItem as Plan;
      if (!plan.measures?.length) {
        this.showDispatchNotice(`Der Plan „${plan.name}“ enthält keine Maßnahmen.`, true);
        return;
      }
      this.flow.addPlan(plan, index);
    } else {
      this.flow.addMeasure(rawItem as Measure, index);
    }

    if (!this.flow.canReachMobile) {
      this.showDispatchNotice(
        'Keine aktive Verbindung zum Ersthelfer – die Schritte werden übertragen, sobald der Videoanruf steht.',
        true,
      );
    }
  }

  removeFromQueue(step: FlowStep, event?: Event): void {
    event?.stopPropagation();
    const prev = [...this.flow.pendingSteps()];
    this.flow.removePending(step.uid);
    this.showDispatchNotice(`„${step.name}“ entfernt.`, false, prev);
  }

  removePlanGroup(step: FlowStep, event?: Event): void {
    event?.stopPropagation();
    if (!step.planInstanceId) return;
    const prev = [...this.flow.pendingSteps()];
    this.flow.removePlanInstance(step.planInstanceId);
    this.showDispatchNotice(`Plan „${step.planName}“ entfernt.`, false, prev);
  }

  clearQueue(): void {
    const prev = [...this.flow.pendingSteps()];
    if (prev.length === 0) return;
    this.flow.clearPending();
    this.showDispatchNotice(`${prev.length} offene Schritte entfernt.`, false, prev);
  }

  undoLastRemoval(): void {
    if (!this.undoPendingSnapshot) return;
    this.flow.restorePendingSnapshot(this.undoPendingSnapshot);
    this.dismissNotice();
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
    const steps = [...this.flow.completedSteps(), ...this.flow.pendingSteps()];
    if (type === 'measure') {
      return steps.filter((s) => !s.planInstanceId && s.measureId === id).length;
    }
    return new Set(steps.filter((s) => s.planId === id).map((s) => s.planInstanceId)).size;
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
    openDialogFromTrigger(
      this.dialog,
      PreviewPlanDialog,
      {
        width: '650px',
        panelClass: 'preview-plan-dialog',
        data: { plan, isSelected: this.countInQueue('plan', plan.id) > 0 },
      },
      event,
    );
  }

  previewMeasure(measure: Measure, event?: Event): void {
    event?.stopPropagation();
    openDialogFromTrigger(
      this.dialog,
      PreviewMeasureDialog,
      {
        width: '550px',
        panelClass: 'preview-measure-dialog',
        data: {
          measure,
          isSelected: this.countInQueue('measure', measure.id) > 0,
          toggleSelection: true,
        },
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
    return 'Vorheriger Schritt am Handy (Alt+←)';
  }

  get advanceTooltip(): string {
    if (!this.flow.canReachMobile) return 'Nicht mit Ersthelfer-Handy verbunden';
    if (!this.flow.currentStep()) return 'Alle Schritte erledigt';
    return 'Nächster Schritt am Handy (Alt+→)';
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

  private startNavigationPending(dir: 'prev' | 'next'): void {
    this.navigationPendingDirection = dir;
    this.cdr.markForCheck();
    if (this.navigationTimer) clearTimeout(this.navigationTimer);
    this.navigationTimer = setTimeout(() => {
      if (this.navigationPendingDirection !== null) {
        this.navigationPendingDirection = null;
        this.navigationTimer = null;
        this.showDispatchNotice(
          'Keine Rückmeldung vom Ersthelfer-Handy – Schrittwechsel ggf. erneut senden.',
          true,
        );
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
    if (!lastCompleted) return 0;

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

  alignHistoryScroll(forceBehavior?: ScrollBehavior): void {
    const body = this.queueBody?.nativeElement;
    if (!body) return;

    this.isViewingOlderHistory.set(false);

    const reducedMotion =
      typeof window !== 'undefined' &&
      window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    const behavior: ScrollBehavior = forceBehavior ?? (reducedMotion ? 'auto' : 'smooth');

    if (this.flow.completedSteps().length <= 1) {
      this.beginProgrammaticScroll();
      body.scrollTo({ top: 0, behavior });
      return;
    }

    const targetTop = this.computeLastCompletedScrollTop(body);
    this.beginProgrammaticScroll();
    body.scrollTo({ top: targetTop, behavior });
  }

  onQueueScroll(): void {
    if (this.suppressScrollDetection) return;
    const body = this.queueBody?.nativeElement;
    if (!body || this.flow.completedSteps().length <= 1) {
      if (this.isViewingOlderHistory()) this.isViewingOlderHistory.set(false);
      return;
    }
    const anchorTop = this.computeLastCompletedScrollTop(body);
    const maxScrollTop = Math.max(0, body.scrollHeight - body.clientHeight);
    const effectiveAnchor = Math.min(anchorTop, maxScrollTop);
    const viewingOlder = effectiveAnchor > 12 && body.scrollTop < effectiveAnchor - 12;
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

  dismissNotice(): void {
    this.dispatchNotice = null;
    this.undoPendingSnapshot = null;
    if (this.dispatchTimer) {
      clearTimeout(this.dispatchTimer);
      this.dispatchTimer = null;
    }
    this.cdr.markForCheck();
  }

  private showDispatchNotice(
    msg: string,
    isError = false,
    undoSnapshot: FlowStep[] | null = null,
  ): void {
    this.dispatchNotice = msg;
    this.dispatchError = isError;
    this.undoPendingSnapshot = undoSnapshot;

    if (this.dispatchTimer) clearTimeout(this.dispatchTimer);
    this.dispatchTimer = setTimeout(() => {
      this.dispatchNotice = null;
      this.undoPendingSnapshot = null;
      this.dispatchTimer = null;
      this.cdr.markForCheck();
    }, 6000);
    this.cdr.markForCheck();
  }
}
