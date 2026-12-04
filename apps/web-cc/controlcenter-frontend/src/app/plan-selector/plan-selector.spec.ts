import { TestBed, ComponentFixture } from '@angular/core/testing';
import { provideZonelessChangeDetection } from '@angular/core';
import { provideHttpClient } from '@angular/common/http';
import { provideHttpClientTesting } from '@angular/common/http/testing';
import { BehaviorSubject } from 'rxjs';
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
    measuresSubject = new BehaviorSubject<Measure[]>(catalogMeasures);
    plansSubject = new BehaviorSubject<Plan[]>(catalogPlans);
    emittedEvents = [];
    listeners = new Map();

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
          },
        },
        {
          provide: SignalingService,
          useValue: {
            isConnected: true,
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
    component.clearSearch();
    fixture.detectChanges();
  });

  afterEach(() => {
    flowService.reset();
    fixture.destroy();
  });

  it('should display only featured plans/measures initially and reveal hidden items via search (#159)', () => {
    const compiled = fixture.nativeElement as HTMLElement;

    expect(component.filteredPlans.length).toBe(4);
    expect(component.filteredPlans.map((p) => p.name)).toEqual([
      'Reanimation Erwachsene',
      'Bewusstlos mit normaler Atmung',
      'Starke Blutung',
      'Ersticken durch Fremdkörper',
    ]);

    expect(component.filteredMeasures.length).toBe(5);
    expect(component.filteredMeasures.map((m) => m.name)).toEqual([
      'Herzdruckmassage (Erwachsene)',
      'Stabile Seitenlage',
      'Defibrillator (AED) anwenden',
      'Blutung durch direkten Druck stoppen',
      'Druckverband anlegen',
    ]);

    const hint = compiled.querySelector('.catalog-featured-hint');
    expect(hint).toBeTruthy();
    expect(hint?.textContent).toContain('5 Einträge über Suche');

    // "Alle anzeigen"-Toggle macht alle Einträge ohne Suche sichtbar (F4)
    const showAllBtn = compiled.querySelector('.btn-toggle-catalog') as HTMLButtonElement;
    expect(showAllBtn).toBeTruthy();
    showAllBtn.click();
    fixture.detectChanges();
    expect(component.filteredPlans.length).toBe(6);
    expect(component.filteredMeasures.length).toBe(8);
    expect(compiled.querySelector('.btn-toggle-catalog')?.textContent?.trim()).toBe('Nur Wichtigste');

    (compiled.querySelector('.btn-toggle-catalog') as HTMLButtonElement).click();
    fixture.detectChanges();
    expect(component.filteredPlans.length).toBe(4);

    // Suche findet zuvor ausgeblendete Einträge
    component.searchTerm = 'Schlaganfall';
    component.applyFilter();
    fixture.detectChanges();

    expect(component.filteredPlans.map((p) => p.name)).toEqual(['Verdacht auf Schlaganfall']);
    expect(component.filteredMeasures.map((m) => m.name)).toEqual(['Schlaganfall-Schnelltest (FAST)']);
    expect(compiled.querySelector('.catalog-featured-hint')).toBeNull();

    // Suche leeren stellt kuratierte Auswahl wieder her
    component.clearSearch();
    fixture.detectChanges();
    expect(component.filteredPlans.length).toBe(4);
    expect(component.filteredMeasures.length).toBe(5);
  });

  it('should auto-expand the active measure details, hide redundant preview when expanded, and update on step transitions (#160, F7)', () => {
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

    // Manuelles Zuklappen testen -> Vorschau-Button erscheint wieder
    const collapseBtn = compiled.querySelector('.toggle-expand') as HTMLButtonElement;
    collapseBtn.click();
    fixture.detectChanges();
    expect(compiled.querySelectorAll('.queue-item-details').length).toBe(0);
    expect(currentRow.querySelector('.row-action-btn.preview')).toBeTruthy();

    // Wechsel zum nächsten Schritt klappt neuen Schritt automatisch auf
    triggerProgress(step2.uid, [step1.uid]);
    expandedDetails = compiled.querySelectorAll('.queue-item-details');
    expect(expandedDetails.length).toBe(1);
    expect(expandedDetails[0].textContent).toContain('Elektroden aufkleben.');
  });

  it('should integrate remote navigation into queue column with pending feedback and keyboard shortcuts (#161, F2, F5, F6)', () => {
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

    // Nach Rückkehr vom Handy sind Pending-Status & Buttons zurückgesetzt
    triggerProgress(step1.uid, []);
    expect(prevBtn().getAttribute('aria-busy')).toBe('false');
    expect(prevBtn().disabled).toBeTrue();
    expect(nextBtn().disabled).toBeFalse();

    // Alt+ArrowRight Shortcut löst Weiter aus (F6)
    emittedEvents = [];
    const altRight = new KeyboardEvent('keydown', { key: 'ArrowRight', altKey: true });
    component.handleKeyboardEvent(altRight);
    fixture.detectChanges();
    expect(emittedEvents.some((e) => e.event === 'instruction-next')).toBeTrue();
  });

  it('should delete queue items immediately with 1 click (no modal) and support Undo in notice banner (F1)', () => {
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

    undoBtn.click();
    fixture.detectChanges();
    expect(flowService.pendingSteps().length).toBe(2);
    expect(compiled.querySelector('.btn-undo-notice')).toBeNull();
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

  it('should keep only the last completed step visible above active and toggle scroll state (#162, F11, F12)', () => {
    component.addToQueue('measure', catalogMeasures[0]);
    component.addToQueue('measure', catalogMeasures[1]);
    component.addToQueue('measure', catalogMeasures[3]);
    fixture.detectChanges();

    const [step1, step2, step3] = flowService.pendingSteps();
    const queueBodyEl = component.queueBody!.nativeElement;
    const scrollToSpy = spyOn(queueBodyEl, 'scrollTo');

    triggerProgress(step3.uid, [step1.uid, step2.uid]);
    component.alignHistoryScroll('auto');

    const compiled = fixture.nativeElement as HTMLElement;
    const lastCompleted = compiled.querySelectorAll('[data-last-completed="true"]');
    expect(lastCompleted.length).toBe(1);
    expect(lastCompleted[0].textContent).toContain('Herzdruckmassage (Erwachsene)');
    expect(lastCompleted[0].querySelector('.last-completed-badge')?.textContent?.trim()).toBe('Zuletzt');
    expect(compiled.querySelector('.queue-pending-region')?.classList.contains('has-scrolled-history')).toBeTrue();
    expect(compiled.querySelector('.btn-scroll-history')?.textContent).toContain('1 ältere');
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

    const bodyEl = component.queueBody!.nativeElement;
    const stickyEl = hostEl.querySelector('.history-sticky') as HTMLElement;
    const lastCompletedEl = hostEl.querySelector('[data-last-completed="true"]') as HTMLElement;
    expect(stickyEl).toBeTruthy();
    expect(lastCompletedEl).toBeTruthy();

    const bodyRect = bodyEl.getBoundingClientRect();
    const stickyRect = stickyEl.getBoundingClientRect();
    const lastRect = lastCompletedEl.getBoundingClientRect();

    expect(Math.abs(stickyRect.top - bodyRect.top)).toBeLessThanOrEqual(1);
    expect(lastRect.top).toBeGreaterThanOrEqual(stickyRect.bottom - 1);
    expect(lastRect.top).toBeLessThanOrEqual(stickyRect.bottom + 14);

    // Nach Ablauf der programmatischen Scroll-Sperre darf der Anchor-Status nicht auf "Aktuell" kippen
    await new Promise((resolve) => setTimeout(resolve, 480));
    component.onQueueScroll();
    fixture.detectChanges();

    expect(component.isViewingOlderHistory()).toBeFalse();
    expect(hostEl.querySelector('.btn-scroll-history')?.textContent).toContain('2 ältere');
  });
});
