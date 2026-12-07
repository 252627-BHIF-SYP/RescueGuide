import { TestBed, ComponentFixture } from '@angular/core/testing';
import { provideZonelessChangeDetection, signal } from '@angular/core';
import { provideHttpClient } from '@angular/common/http';
import { provideHttpClientTesting } from '@angular/common/http/testing';
import { MatDialog } from '@angular/material/dialog';
import { BehaviorSubject, EMPTY } from 'rxjs';
import { PlanSelector } from './plan-selector';
import { InstructionMenuService, Measure, Plan } from '../services/instruction-menu.service';
import { SignalingService } from '../services/signaling.service';
import { CallContextService } from '../services/call-context.service';
import { InstructionFlowService } from '../services/instruction-flow.service';

describe('PlanSelector', () => {
  let component: PlanSelector;
  let fixture: ComponentFixture<PlanSelector>;
  let measuresSubject: BehaviorSubject<Measure[]>;
  let plansSubject: BehaviorSubject<Plan[]>;
  let flowService: InstructionFlowService;
  let emittedEvents: { event: string; payload: any }[];
  let listeners: Map<string, Set<(data: any) => void>>;
  let signalingConnected: ReturnType<typeof signal<boolean>>;

  const catalogMeasures: Measure[] = [
    { id: 1, name: 'Eigenschutz & Notfallstelle sichern', description: 'Gefahren prüfen.', tags: ['Basis'] },
    { id: 2, name: 'Herzdruckmassage (Erwachsene)', description: '30x drücken, 5-6 cm tief.', tags: ['Reanimation'] },
    { id: 3, name: 'Stabile Seitenlage', description: 'Person seitlich lagern.', tags: ['Bewusstsein'] },
    { id: 4, name: 'Defibrillator (AED) anwenden', description: 'Elektroden aufkleben.', tags: ['Reanimation'] },
    { id: 5, name: 'Blutung durch direkten Druck stoppen', description: 'Fest auf Wunde drücken.', tags: ['Blutung'] },
    { id: 6, name: 'Druckverband anlegen', description: 'Polster straff umwickeln.', tags: ['Blutung'] },
    { id: 7, name: 'Verbrennung kühlen', description: 'Mit handwarmem Wasser kühlen.', tags: ['Verbrennung'] },
    { id: 8, name: 'Schlaganfall-Schnelltest (FAST)', description: 'Gesicht, Arme, Sprache prüfen.', tags: ['Schlaganfall'] },
  ];

  const catalogPlans: Plan[] = [
    { id: 10, name: 'Reanimation Erwachsene', tags: ['Reanimation'], measures: [catalogMeasures[1], catalogMeasures[3]] },
    { id: 11, name: 'Bewusstlos mit normaler Atmung', tags: ['Bewusstsein'], measures: [catalogMeasures[2]] },
    { id: 12, name: 'Starke Blutung', tags: ['Blutung'], measures: [catalogMeasures[4], catalogMeasures[5]] },
    { id: 13, name: 'Verbrennung / Verbrühung', tags: ['Verbrennung'], measures: [catalogMeasures[6]] },
    { id: 14, name: 'Ersticken durch Fremdkörper', tags: ['Atmung'], measures: [catalogMeasures[0]] },
    { id: 15, name: 'Verdacht auf Schlaganfall', tags: ['Schlaganfall'], measures: [catalogMeasures[7]] },
  ];

  function triggerProgress(currentUid: string | null, completedUids: string[]): void {
    listeners.get('instruction-progress')?.forEach((cb) =>
      cb({
        from: 'mobile-user-1',
        progress: {
          currentUid,
          completed: completedUids.map((uid, idx) => ({
            uid,
            completedAt: `2026-12-04T12:0${idx}:00.000Z`,
          })),
        },
      }),
    );
    fixture.detectChanges();
  }

  beforeEach(async () => {
    try { sessionStorage.clear(); } catch {}
    measuresSubject = new BehaviorSubject<Measure[]>(catalogMeasures);
    plansSubject = new BehaviorSubject<Plan[]>(catalogPlans);
    emittedEvents = [];
    listeners = new Map();
    signalingConnected = signal(true);

    await TestBed.configureTestingModule({
      imports: [PlanSelector],
      providers: [
        provideZonelessChangeDetection(),
        provideHttpClient(),
        provideHttpClientTesting(),
        CallContextService,
        {
          provide: InstructionMenuService,
          useValue: {
            fetchInitialData: () => {},
            plans$: plansSubject.asObservable(),
            availableMeasures$: measuresSubject.asObservable(),
            loading: signal(false),
            usingFallbackCatalog: signal(false),
            loadError: signal(false),
          },
        },
        {
          provide: SignalingService,
          useValue: {
            connected: signalingConnected,
            get isConnected() {
              return signalingConnected();
            },
            connect: () => {},
            on: (event: string, cb: (data: any) => void) => {
              if (!listeners.has(event)) listeners.set(event, new Set());
              listeners.get(event)!.add(cb);
            },
            off: () => {},
            emit: (event: string, payload: any) => {
              emittedEvents.push({ event, payload });
            },
          },
        },
      ],
    }).compileComponents();

    const callContext = TestBed.inject(CallContextService);
    callContext.setActiveCallId('mobile-user-1');
    flowService = TestBed.inject(InstructionFlowService);
    flowService.reset();

    fixture = TestBed.createComponent(PlanSelector);
    component = fixture.componentInstance;
    component.selectFeaturedFilter();
    component.clearSearch();
    fixture.detectChanges();
  });

  afterEach(() => {
    flowService.reset();
    try { sessionStorage.clear(); } catch {}
    fixture.destroy();
  });

  it('should display only featured plans/measures initially and reveal hidden items via search (#159, F8)', () => {
    const compiled = fixture.nativeElement as HTMLElement;

    expect(component.filteredPlans.length).toBe(4);
    expect(component.filteredPlans.map((p) => p.name)).toEqual([
      'Reanimation Erwachsene',
      'Bewusstlos mit normaler Atmung',
      'Starke Blutung',
      'Ersticken durch Fremdkörper',
    ]);

    expect(component.filteredMeasures.length).toBe(4);
    expect(component.filteredMeasures.map((m) => m.name)).toEqual([
      'Herzdruckmassage (Erwachsene)',
      'Stabile Seitenlage',
      'Defibrillator (AED) anwenden',
      'Blutung durch direkten Druck stoppen',
    ]);

    // Kein separates "Alle anzeigen"-Banner unter der Liste oder im Header; alle Filter sitzen direkt in .filter-pills
    expect(compiled.querySelector('.catalog-featured-hint')).toBeNull();
    expect(compiled.querySelector('.btn-toggle-catalog')).toBeNull();

    const getScopeBtns = () =>
      Array.from(compiled.querySelectorAll('.filter-scope-group .scope-btn')) as HTMLButtonElement[];
    const getCategoryPills = () =>
      Array.from(compiled.querySelectorAll('.filter-pills .filter-pill')) as HTMLButtonElement[];

    expect(getScopeBtns().map((b) => b.textContent?.replace(/\s+/g, '').trim())).toEqual([
      'Wichtigste8',
      'Alle14',
    ]);
    expect(getCategoryPills().map((p) => p.textContent?.replace(/\s+/g, '').trim())).toEqual([
      'Pläne4',
      'Maßnahmen4',
    ]);
    expect(getScopeBtns()[0].classList.contains('active')).toBeTrue();

    // Kombinierbar: erst "Maßnahmen" innerhalb von "Wichtigste" wählen -> 4 von 8 Maßnahmen
    getCategoryPills()[1].click();
    fixture.detectChanges();
    expect(component.filterCategory).toBe('measures');
    expect(component.showAllCatalog).toBeFalse();
    expect(component.filteredMeasures.length).toBe(4);
    expect(component.catalogStatsText).toBe('4 von 8 Maßnahmen');
    expect(getCategoryPills()[1].classList.contains('active')).toBeTrue();

    // Danach auf "Alle" umschalten -> aktive Kategorie "Maßnahmen" bleibt erhalten (8 Sofortmaßnahmen)
    getScopeBtns()[1].click();
    fixture.detectChanges();
    expect(component.filterCategory).toBe('measures');
    expect(component.showAllCatalog).toBeTrue();
    expect(component.filteredMeasures.length).toBe(8);
    expect(component.catalogStatsText).toBe('8 Sofortmaßnahmen');
    expect(getScopeBtns()[1].classList.contains('active')).toBeTrue();
    expect(getCategoryPills()[1].classList.contains('active')).toBeTrue();

    // Auf "Pläne" wechseln -> Scope "Alle" bleibt erhalten (6 Einsatzpläne)
    getCategoryPills()[0].click();
    fixture.detectChanges();
    expect(component.filterCategory).toBe('plans');
    expect(component.showAllCatalog).toBeTrue();
    expect(component.filteredPlans.length).toBe(6);
    expect(component.catalogStatsText).toBe('6 Einsatzpläne');

    // Zurück auf "Wichtigste" schalten -> "Pläne" bleibt kombiniert aktiv (4 von 6 Plänen)
    getScopeBtns()[0].click();
    fixture.detectChanges();
    expect(component.filterCategory).toBe('plans');
    expect(component.showAllCatalog).toBeFalse();
    expect(component.filteredPlans.length).toBe(4);
    expect(component.catalogStatsText).toBe('4 von 6 Plänen');

    // Erneuter Klick auf aktive Kategorie "Pläne" hebt den Typfilter auf
    getCategoryPills()[0].click();
    fixture.detectChanges();
    expect(component.filterCategory).toBe('all');
    expect(component.filteredPlans.length).toBe(4);
    expect(component.filteredMeasures.length).toBe(4);

    // Suche findet zuvor ausgeblendete Einträge und lässt sich mit Typfilter kombinieren
    component.searchTerm = 'Schlaganfall';
    component.applyFilter();
    fixture.detectChanges();

    expect(component.filteredPlans.map((p) => p.name)).toEqual(['Verdacht auf Schlaganfall']);
    expect(component.filteredMeasures.map((m) => m.name)).toEqual(['Schlaganfall-Schnelltest (FAST)']);
    expect(getScopeBtns()[0].disabled).toBeTrue();
    expect(getCategoryPills().map((p) => p.textContent?.replace(/\s+/g, '').trim())).toEqual([
      'Pläne1',
      'Maßnahmen1',
    ]);

    getCategoryPills()[0].click();
    fixture.detectChanges();
    expect(component.filterCategory).toBe('plans');
    expect(component.catalogStatsText).toBe('1 Einsatzplan');

    getCategoryPills()[0].click();
    fixture.detectChanges();

    // Kombinierter Leerzustand: Suche trifft nur Maßnahme, Typfilter steht auf "Pläne"
    component.searchTerm = 'handwarmem';
    component.applyFilter();
    getCategoryPills()[0].click();
    fixture.detectChanges();

    expect(component.displayedCatalogCount).toBe(0);
    expect(component.visibleCatalogCount).toBe(1);
    const emptyState = compiled.querySelector('.catalog-empty-state') as HTMLElement;
    expect(emptyState).toBeTruthy();
    expect(emptyState.textContent).toContain('Keine Einsatzpläne für „handwarmem“ gefunden.');
    (emptyState.querySelector('button') as HTMLButtonElement).click();
    fixture.detectChanges();
    expect(component.filterCategory).toBe('all');
    expect(compiled.querySelector('.catalog-empty-state')).toBeNull();

    // Suche leeren stellt kuratierte Auswahl wieder her
    component.clearSearch();
    fixture.detectChanges();
    expect(component.filteredPlans.length).toBe(4);
    expect(component.filteredMeasures.length).toBe(4);
  });

  it('should auto-expand the active measure details, omit preview icon on active row, and update on step transitions (#160, F9)', () => {
    component.addToQueue('measure', catalogMeasures[1]);
    component.addToQueue('measure', catalogMeasures[3]);
    fixture.detectChanges();

    const compiled = fixture.nativeElement as HTMLElement;
    const [step1, step2] = flowService.pendingSteps();

    let expandedDetails = compiled.querySelectorAll('.queue-item-details');
    expect(expandedDetails.length).toBe(1);
    expect(expandedDetails[0].textContent).toContain('30x drücken, 5-6 cm tief.');

    const currentRow = compiled.querySelector('.queue-item-row.current') as HTMLElement;
    expect(currentRow.querySelector('.row-action-btn.preview')).toBeNull();

    // Manuelles Zuklappen hält aktive Zeile ruhig (weiterhin ohne Vorschau-Icon; nicht-aktive Zeile hat Vorschau)
    const collapseBtn = compiled.querySelector('.toggle-expand') as HTMLButtonElement;
    collapseBtn.click();
    fixture.detectChanges();
    expect(compiled.querySelectorAll('.queue-item-details').length).toBe(0);
    expect(currentRow.querySelector('.row-action-btn.preview')).toBeNull();

    const rows = compiled.querySelectorAll('.queue-item-row:not(.frozen)');
    expect(rows[1].querySelector('.row-action-btn.preview')).toBeTruthy();

    // Wechsel zum nächsten Schritt klappt neuen Schritt automatisch auf
    triggerProgress(step2.uid, [step1.uid]);
    expandedDetails = compiled.querySelectorAll('.queue-item-details');
    expect(expandedDetails.length).toBe(1);
    expect(expandedDetails[0].textContent).toContain('Elektroden aufkleben.');
  });

  it('should integrate remote navigation into queue column with safe Ctrl+Shift shortcuts (#161, F2, F5)', () => {
    component.addToQueue('measure', catalogMeasures[1]);
    component.addToQueue('measure', catalogMeasures[3]);
    fixture.detectChanges();

    const compiled = fixture.nativeElement as HTMLElement;
    const queueCol = compiled.querySelector('.queue-column') as HTMLElement;
    const prevBtn = () => queueCol.querySelector('.btn-nav-instruction.prev') as HTMLButtonElement;
    const nextBtn = () => queueCol.querySelector('.btn-nav-instruction.next') as HTMLButtonElement;

    expect(prevBtn().disabled).toBeTrue();
    expect(nextBtn().disabled).toBeFalse();

    const [step1, step2] = flowService.pendingSteps();
    triggerProgress(step2.uid, [step1.uid]);

    expect(prevBtn().disabled).toBeFalse();
    emittedEvents = [];

    prevBtn().click();
    fixture.detectChanges();
    expect(emittedEvents.some((e) => e.event === 'instruction-previous')).toBeTrue();
    expect(prevBtn().getAttribute('aria-busy')).toBe('true');

    // Alt+ArrowLeft darf NICHT mehr ausgelöst werden (Browser-Back-Kollision F2)
    emittedEvents = [];
    component.handleKeyboardEvent(new KeyboardEvent('keydown', { key: 'ArrowLeft', altKey: true }));
    expect(emittedEvents.some((e) => e.event === 'instruction-previous')).toBeFalse();

    // Nach Rückkehr vom Handy sind Pending-Status & Buttons zurückgesetzt
    triggerProgress(step1.uid, []);
    expect(prevBtn().getAttribute('aria-busy')).toBe('false');
    expect(prevBtn().disabled).toBeTrue();
    expect(nextBtn().disabled).toBeFalse();

    // Ctrl+Shift+ArrowRight Shortcut löst Weiter sicher aus (F2)
    emittedEvents = [];
    const ctrlShiftRight = new KeyboardEvent('keydown', {
      key: 'ArrowRight',
      ctrlKey: true,
      shiftKey: true,
    });
    component.handleKeyboardEvent(ctrlShiftRight);
    fixture.detectChanges();
    expect(emittedEvents.some((e) => e.event === 'instruction-next')).toBeTrue();
  });

  it('should delete queue items immediately with 1 click, preserve newer items on surgical Undo, and support Ctrl+Z (F1, F3, F17)', () => {
    component.addToQueue('measure', catalogMeasures[1]);
    component.addToQueue('measure', catalogMeasures[3]);
    fixture.detectChanges();

    const compiled = fixture.nativeElement as HTMLElement;
    const removeBtn = compiled.querySelector('.btn-remove-queue') as HTMLButtonElement;
    removeBtn.click();
    fixture.detectChanges();

    expect(flowService.pendingSteps().length).toBe(1);
    const undoBtn = compiled.querySelector('.btn-undo-notice') as HTMLButtonElement;
    expect(undoBtn).toBeTruthy();

    // Nach Löschen wird ein neuer Schritt ergänzt -> Undo fügt gelöschten wieder vorne ein ohne neuen zu verlieren
    component.addToQueue('measure', catalogMeasures[2]);
    fixture.detectChanges();
    expect(flowService.pendingSteps().length).toBe(2);

    component.handleKeyboardEvent(new KeyboardEvent('keydown', { key: 'z', ctrlKey: true }));
    fixture.detectChanges();
    expect(flowService.pendingSteps().length).toBe(3);
    expect(flowService.pendingSteps()[0].name).toBe('Herzdruckmassage (Erwachsene)');
    expect(compiled.querySelector('.btn-undo-notice')).toBeNull();

    // Singular-Grammatik bei 1 übrigem Schritt
    flowService.removePending(flowService.pendingSteps()[0].uid);
    flowService.removePending(flowService.pendingSteps()[0].uid);
    fixture.detectChanges();
    component.clearQueue();
    fixture.detectChanges();
    expect(compiled.querySelector('.undo-text')?.textContent?.trim()).toBe('1 offenen Schritt entfernt.');
  });

  it('should pass callable toggleSelection handler to PreviewMeasureDialog (F1 crash fix) and support Enter dispatch from search (F5)', () => {
    const componentDialog = fixture.debugElement.injector.get(MatDialog);
    const dialogSpy = spyOn(componentDialog, 'open').and.returnValue({
      id: 'test-dlg',
      beforeClosed: () => EMPTY,
    } as any);
    component.previewMeasure(catalogMeasures[1]);
    expect(dialogSpy).toHaveBeenCalled();
    const measureConfig = dialogSpy.calls.mostRecent().args[1] as {
      width?: string;
      maxWidth?: string;
      maxHeight?: string;
      panelClass?: string[];
      data?: { toggleSelection?: unknown };
    };
    expect(typeof measureConfig.data?.toggleSelection).toBe('function');
    expect(measureConfig.width).toBe('780px');
    expect(measureConfig.maxWidth).toBe('94vw');
    expect(measureConfig.maxHeight).toBe('92dvh');
    expect(measureConfig.panelClass).toContain('preview-measure-dialog');

    component.previewPlan(catalogPlans[0]);
    const planConfig = dialogSpy.calls.mostRecent().args[1] as {
      width?: string;
      maxWidth?: string;
      maxHeight?: string;
      panelClass?: string[];
    };
    expect(planConfig.width).toBe('960px');
    expect(planConfig.maxWidth).toBe('94vw');
    expect(planConfig.maxHeight).toBe('92dvh');
    expect(planConfig.panelClass).toContain('preview-plan-dialog');

    // Suche + Enter übergibt gewählten Katalog-Eintrag direkt (F5)
    const inputEl = component.catalogSearchInput!.nativeElement;
    component.searchTerm = 'Seitenlage';
    component.applyFilter();
    fixture.detectChanges();

    const enterEv = new KeyboardEvent('keydown', { key: 'Enter' });
    Object.defineProperty(enterEv, 'target', { value: inputEl });
    component.handleKeyboardEvent(enterEv);
    fixture.detectChanges();

    expect(flowService.pendingSteps().some((s) => s.name === 'Stabile Seitenlage')).toBeTrue();
  });

  it('should not clear search on Escape when component is hidden (F13)', () => {
    component.searchTerm = 'Verbrennung';
    component.applyFilter();
    fixture.detectChanges();

    const inputEl = component.catalogSearchInput!.nativeElement;
    spyOnProperty(inputEl, 'offsetParent', 'get').and.returnValue(null);

    component.handleKeyboardEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    fixture.detectChanges();

    expect(component.searchTerm).toBe('Verbrennung');
  });

  it('should keep only the last completed step visible above active and toggle scroll state when history overflows (#162, F14)', () => {
    const hostEl = fixture.nativeElement as HTMLElement;
    hostEl.style.display = 'block';
    hostEl.style.height = '420px';
    hostEl.style.width = '980px';

    component.addToQueue('measure', catalogMeasures[0]);
    component.addToQueue('measure', catalogMeasures[1]);
    component.addToQueue('measure', catalogMeasures[2]);
    component.addToQueue('measure', catalogMeasures[3]);
    fixture.detectChanges();

    const [step1, step2, step3, step4] = flowService.pendingSteps();
    const queueBodyEl = component.queueBody!.nativeElement;
    const scrollToSpy = spyOn(queueBodyEl, 'scrollTo');

    triggerProgress(step4.uid, [step1.uid, step2.uid, step3.uid]);
    component.alignHistoryScroll('auto');
    fixture.detectChanges();

    const compiled = fixture.nativeElement as HTMLElement;
    const lastCompleted = compiled.querySelectorAll('[data-last-completed="true"]');
    expect(lastCompleted.length).toBe(1);
    expect(lastCompleted[0].textContent).toContain('Stabile Seitenlage');
    expect(lastCompleted[0].querySelector('.last-completed-badge')?.textContent?.trim()).toBe('Zuletzt');
    expect(compiled.querySelector('.queue-pending-region')?.classList.contains('has-scrolled-history')).toBeTrue();
    expect(compiled.querySelector('.btn-scroll-history')?.textContent).toContain('2 ältere');
    expect(scrollToSpy).toHaveBeenCalled();

    scrollToSpy.calls.reset();
    (compiled.querySelector('.btn-scroll-history') as HTMLButtonElement).click();
    fixture.detectChanges();
    expect(scrollToSpy).toHaveBeenCalled();
    const lastScrollArg = scrollToSpy.calls.mostRecent().args[0] as unknown as ScrollToOptions;
    expect(lastScrollArg.top).toBe(0);
    expect(compiled.querySelector('.btn-scroll-history')?.textContent).toContain('Aktuell');
  });

  it('should align .history-sticky flush with .queue-body top and anchor last completed below it in real layout', async () => {
    const hostEl = fixture.nativeElement as HTMLElement;
    hostEl.style.display = 'block';
    hostEl.style.height = '520px';
    hostEl.style.width = '980px';

    component.addToQueue('measure', catalogMeasures[0]);
    component.addToQueue('measure', catalogMeasures[1]);
    component.addToQueue('measure', catalogMeasures[2]);
    component.addToQueue('measure', catalogMeasures[3]);
    fixture.detectChanges();

    const [step1, step2, step3, step4] = flowService.pendingSteps();
    triggerProgress(step4.uid, [step1.uid, step2.uid, step3.uid]);
    component.alignHistoryScroll('auto');
    fixture.detectChanges();

    const topLevelControls = Array.from(
      hostEl.querySelectorAll('.filter-pills .filter-scope-group, .filter-pills .filter-pill'),
    ) as HTMLElement[];
    const scopeBtns = Array.from(hostEl.querySelectorAll('.filter-pills .scope-btn')) as HTMLElement[];
    expect(topLevelControls.length).toBe(3);
    expect(scopeBtns.length).toBe(2);
    const firstControlTop = topLevelControls[0].getBoundingClientRect().top;
    for (const ctrl of topLevelControls) {
      expect(Math.abs(ctrl.getBoundingClientRect().top - firstControlTop)).toBeLessThanOrEqual(1);
    }
    expect(Math.abs(scopeBtns[0].getBoundingClientRect().top - scopeBtns[1].getBoundingClientRect().top)).toBeLessThanOrEqual(1);

    const bodyEl = component.queueBody!.nativeElement;
    const stickyEl = hostEl.querySelector('.history-sticky') as HTMLElement;
    const lastCompletedEl = hostEl.querySelector('[data-last-completed="true"]') as HTMLElement;
    expect(stickyEl).toBeTruthy();
    expect(lastCompletedEl).toBeTruthy();

    const bodyRect = bodyEl.getBoundingClientRect();
    const stickyRect = stickyEl.getBoundingClientRect();
    const lastRect = lastCompletedEl.getBoundingClientRect();

    expect(Math.abs(stickyRect.top - bodyRect.top)).toBeLessThanOrEqual(1);
    const stickyStyle = getComputedStyle(stickyEl);
    expect(parseFloat(stickyStyle.paddingLeft)).toBeGreaterThanOrEqual(12);
    expect(parseFloat(stickyStyle.paddingBottom)).toBeGreaterThanOrEqual(8);
    expect(lastRect.top).toBeGreaterThanOrEqual(stickyRect.bottom - 1);
    expect(lastRect.top).toBeLessThanOrEqual(stickyRect.bottom + 14);

    // Nach Ablauf der programmatischen Scroll-Sperre darf der Anchor-Status nicht auf "Aktuell" kippen
    await new Promise((resolve) => setTimeout(resolve, 480));
    component.onQueueScroll();
    fixture.detectChanges();

    expect(component.isViewingOlderHistory()).toBeFalse();
    expect(hostEl.querySelector('.btn-scroll-history')?.textContent).toContain('2 ältere');
  });

  it('should omit extra promote-to-top controls so reordering uses drag-and-drop or up/down', () => {
    component.addToQueue('measure', catalogMeasures[0]);
    component.addToQueue('measure', catalogMeasures[1]);
    component.addToQueue('measure', catalogMeasures[3]);
    fixture.detectChanges();

    const compiled = fixture.nativeElement as HTMLElement;
    expect(compiled.querySelector('.btn-notice-action')).toBeNull();
    expect(compiled.querySelector('.promote-btn')).toBeNull();
  });

  it('should gate active label on sync state (F2), locate Offene leeren in pending header (F9), and expose combobox ARIA (F5)', () => {
    const compiled = fixture.nativeElement as HTMLElement;

    const inputEl = component.catalogSearchInput!.nativeElement;
    expect(inputEl.getAttribute('role')).toBe('combobox');
    expect(inputEl.getAttribute('aria-controls')).toBe('catalogDropList');
    const listboxEl = compiled.querySelector('#catalogDropList') as HTMLElement;
    expect(listboxEl.getAttribute('role')).toBe('listbox');
    expect(listboxEl.querySelector('.catalog-item-card')?.getAttribute('role')).toBe('option');

    signalingConnected.set(false);
    component.addToQueue('measure', catalogMeasures[0]);
    fixture.detectChanges();

    expect(compiled.querySelector('.progress-current-copy')?.textContent).toContain('Vorgemerkt (Offline):');
    expect(compiled.querySelector('.queue-header-badges .btn-clear-queue')).toBeNull();
    expect(compiled.querySelector('.flow-section-label.pending .btn-clear-queue')).toBeTruthy();

    signalingConnected.set(true);
    flowService.sync();
    fixture.detectChanges();
    expect(compiled.querySelector('.progress-current-copy')?.textContent).toContain('Live am Handy:');
  });

  it('should support multi-step Undo stack and Ctrl+Z while search input has focus (F6)', () => {
    component.addToQueue('measure', catalogMeasures[0]);
    component.addToQueue('measure', catalogMeasures[1]);
    fixture.detectChanges();

    const [step1, step2] = flowService.pendingSteps();
    component.removeFromQueue(step2);
    component.removeFromQueue(step1);
    fixture.detectChanges();

    expect(flowService.pendingSteps().length).toBe(0);
    expect(component.undoStackCount).toBe(2);

    const compiled = fixture.nativeElement as HTMLElement;
    expect(compiled.querySelector('.undo-stack-badge')?.textContent?.trim()).toBe('+1');

    // Strg+Z direkt aus dem fokussierten Suchfeld heraus (sofern Suche danach nicht geändert wurde)
    const inputEl = component.catalogSearchInput!.nativeElement;
    const undoKey1 = new KeyboardEvent('keydown', { key: 'z', ctrlKey: true });
    Object.defineProperty(undoKey1, 'target', { value: inputEl });
    component.handleKeyboardEvent(undoKey1);
    fixture.detectChanges();

    expect(flowService.pendingSteps().map((s) => s.name)).toEqual(['Eigenschutz & Notfallstelle sichern']);
    expect(component.undoStackCount).toBe(1);

    const undoKey2 = new KeyboardEvent('keydown', { key: 'z', ctrlKey: true });
    Object.defineProperty(undoKey2, 'target', { value: inputEl });
    component.handleKeyboardEvent(undoKey2);
    fixture.detectChanges();

    expect(flowService.pendingSteps().map((s) => s.name)).toEqual([
      'Eigenschutz & Notfallstelle sichern',
      'Herzdruckmassage (Erwachsene)',
    ]);
    expect(component.undoAction).toBeNull();
  });

  it('should render inline remote-timeout alert with retry button inside queue progress strip (F10)', async () => {
    component.addToQueue('measure', catalogMeasures[0]);
    component.addToQueue('measure', catalogMeasures[1]);
    fixture.detectChanges();

    emittedEvents = [];
    component.advanceMobileInstruction();
    fixture.detectChanges();
    expect(emittedEvents.filter((e) => e.event === 'instruction-next').length).toBe(1);

    await new Promise((resolve) => setTimeout(resolve, 2280));
    fixture.detectChanges();

    const compiled = fixture.nativeElement as HTMLElement;
    const timeoutBar = compiled.querySelector('.queue-progress-strip .remote-timeout-bar') as HTMLElement;
    expect(timeoutBar).toBeTruthy();

    (timeoutBar.querySelector('.btn-timeout-retry') as HTMLButtonElement).click();
    fixture.detectChanges();
    expect(emittedEvents.filter((e) => e.event === 'instruction-next').length).toBe(2);
    expect(component.remoteNavTimeoutDirection).toBeNull();
  });
});
