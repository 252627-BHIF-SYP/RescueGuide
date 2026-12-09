import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideZonelessChangeDetection, signal } from '@angular/core';
import { isObservable, Observable, of, Subject, throwError } from 'rxjs';
import { Dashboard } from './dashboard';
import { AuthService } from '../services/auth.service';
import { DashboardEmergency, DashboardService } from '../services/dashboard.service';
import { EmergencyProtocol, EmergencyService } from '../services/emergency.service';
import { PdfExportService } from '../services/pdf-export.service';

describe('Dashboard', () => {
  let component: Dashboard;
  let fixture: ComponentFixture<Dashboard>;
  let dashboardServiceSpy: jasmine.SpyObj<DashboardService>;
  let emergencyServiceSpy: jasmine.SpyObj<EmergencyService>;
  let pdfExportServiceSpy: jasmine.SpyObj<PdfExportService>;

  const makeEmergency = (overrides: Partial<DashboardEmergency> = {}): DashboardEmergency => ({
    id: 1,
    status: 'Completed',
    startedAt: '2026-10-26T14:00:00.000Z',
    endedAt: '2026-10-26T14:25:00.000Z',
    emergencyType: 'Verkehrsunfall',
    handlerName: 'Max Leitner',
    address: 'Ringstraße 1, 1010 Wien',
    protocolId: 101,
    isArchived: false,
    archivedAt: null,
    ...overrides,
  });

  const makeProtocol = (overrides: Partial<EmergencyProtocol> = {}): EmergencyProtocol => ({
    id: 101,
    emergencyId: 1,
    type: 'Verkehrsunfall',
    callerName: 'Anna Muster',
    callerType: 'Ersthelfer',
    callbackNumber: '+43 664 111222',
    address: 'Ringstraße 1, 1010 Wien',
    injuredCount: 1,
    description: 'Leichte Kollision',
    dispatcherName: 'Max Leitner',
    date: '2026-10-26',
    time: '14:00',
    alarmedRD: true,
    alarmedNA: false,
    alarmedPol: true,
    alarmedFW: false,
    ...overrides,
  });

  const sampleList: DashboardEmergency[] = [
    makeEmergency({
      id: 10,
      status: 'Active',
      startedAt: new Date(Date.now() - 12 * 60_000).toISOString(),
      endedAt: null,
      emergencyType: 'Atemnot',
      handlerName: 'Clara Huber',
      address: 'Mariahilfer Straße 20, 1070 Wien',
    }),
    makeEmergency({
      id: 21,
      status: 'Completed',
      startedAt: '2026-10-26T12:00:00.000Z',
      endedAt: '2026-10-26T12:20:00.000Z',
      emergencyType: 'Sturz',
      handlerName: 'Bernd Kurz',
      address: 'Landstraße 5, 1030 Wien',
    }),
    makeEmergency({
      id: 22,
      status: 'Completed',
      startedAt: '2026-10-25T10:00:00.000Z',
      endedAt: '2026-10-25T10:30:00.000Z',
      emergencyType: 'Brand',
      handlerName: 'Anton Bauer',
      address: 'Praterstern 2, 1020 Wien',
      isArchived: true,
      archivedAt: '2026-10-25T11:00:00.000Z',
    }),
  ];

  beforeEach(async () => {
    dashboardServiceSpy = jasmine.createSpyObj<DashboardService>('DashboardService', [
      'getEmergencies',
      'archiveEmergency',
      'unarchiveEmergency',
    ]);
    emergencyServiceSpy = jasmine.createSpyObj<EmergencyService>('EmergencyService', [
      'getProtocolByEmergencyId',
      'saveProtocolById',
    ]);
    pdfExportServiceSpy = jasmine.createSpyObj<PdfExportService>('PdfExportService', [
      'exportProtocol',
      'exportMultipleProtocols',
    ]);

    dashboardServiceSpy.getEmergencies.and.returnValue(of(sampleList));
    dashboardServiceSpy.archiveEmergency.and.returnValue(of(void 0));
    dashboardServiceSpy.unarchiveEmergency.and.returnValue(of(void 0));
    emergencyServiceSpy.getProtocolByEmergencyId.and.callFake((id) =>
      of(makeProtocol({ id: id + 100, emergencyId: id })),
    );
    emergencyServiceSpy.saveProtocolById.and.returnValue(of({}));
    pdfExportServiceSpy.exportProtocol.and.resolveTo();
    pdfExportServiceSpy.exportMultipleProtocols.and.resolveTo();

    await TestBed.configureTestingModule({
      imports: [Dashboard],
      providers: [
        provideZonelessChangeDetection(),
        { provide: DashboardService, useValue: dashboardServiceSpy },
        { provide: EmergencyService, useValue: emergencyServiceSpy },
        { provide: PdfExportService, useValue: pdfExportServiceSpy },
        {
          provide: AuthService,
          useValue: { userName: signal('Clara Huber') },
        },
      ],
    }).compileComponents();

    fixture = TestBed.createComponent(Dashboard);
    component = fixture.componentInstance;
    fixture.detectChanges();
  });

  afterEach(() => {
    fixture.destroy();
  });

  it('should keep triage & history visible and show stale banner when silent refresh fails (F10)', () => {
    expect(component.emergencies().length).toBe(3);

    dashboardServiceSpy.getEmergencies.and.returnValue(
      throwError(() => new Error('Network error')),
    );
    component.loadEmergencies(true);
    fixture.detectChanges();

    expect(component.error()).toBe('');
    expect(component.refreshError()).toContain('Verbindung unterbrochen');
    const el = fixture.nativeElement as HTMLElement;
    expect(el.querySelector('.stale-banner[role="alert"]')).toBeTruthy();
    expect(el.querySelector('.active-triage-list')).toBeTruthy();
    component.setActiveTab('history');
    fixture.detectChanges();
    expect(el.querySelector('.history-section table.emergency-table')).toBeTruthy();
  });

  it('should prevent slow/fast protocol dialog HTTP race condition and cancel on close (F11)', () => {
    const slow$ = new Subject<EmergencyProtocol>();
    const fast$ = new Subject<EmergencyProtocol>();
    emergencyServiceSpy.getProtocolByEmergencyId.and.callFake((id): Observable<EmergencyProtocol> => {
      return id === 10 ? slow$.asObservable() : fast$.asObservable();
    });

    const first = sampleList[0];
    const second = sampleList[1];

    component.openProtocolDialog(first);
    component.openProtocolDialog(second);

    fast$.next(makeProtocol({ id: 999, emergencyId: second.id, callerName: 'Schnell' }));
    fast$.complete();
    expect(component.selectedProtocol()?.callerName).toBe('Schnell');

    slow$.next(makeProtocol({ id: 888, emergencyId: first.id, callerName: 'Veraltet' }));
    slow$.complete();
    expect(component.selectedProtocol()?.callerName).toBe('Schnell');
    expect(component.selectedEmergency()?.id).toBe(second.id);

    const pending$ = new Subject<EmergencyProtocol>();
    emergencyServiceSpy.getProtocolByEmergencyId.and.returnValue(pending$.asObservable());
    component.openProtocolDialog(first);
    component.closeProtocolDialog(true);
    pending$.next(makeProtocol({ id: 777, emergencyId: first.id, callerName: 'Nach Close' }));
    expect(component.selectedProtocol()).toBeNull();
  });

  it('should keep failed IDs selected and show role="alert" on partial batch PDF export failure (F12)', async () => {
    const secondCompleted = makeEmergency({ id: 23, status: 'Completed' });
    dashboardServiceSpy.getEmergencies.and.returnValue(of([...sampleList, secondCompleted]));
    component.loadEmergencies(true);
    fixture.detectChanges();

    emergencyServiceSpy.getProtocolByEmergencyId.and.callFake((id) =>
      id === 21
        ? throwError(() => new Error('500'))
        : of(makeProtocol({ id: id + 100, emergencyId: id })),
    );

    component.setActiveTab('history');
    component.toggleSelection(23);
    component.toggleSelection(21);
    component.exportSelectedPdfs();
    await fixture.whenStable();
    fixture.detectChanges();

    expect(pdfExportServiceSpy.exportMultipleProtocols).toHaveBeenCalledTimes(1);
    expect(component.selectedIds().has(21)).toBeTrue();
    expect(component.selectedIds().has(23)).toBeFalse();
    expect(component.batchExportError()).toContain('#21');

    const el = fixture.nativeElement as HTMLElement;
    const errEl = el.querySelector('.selection-error[role="alert"]');
    expect(errEl?.textContent).toContain('#21');
  });

  it('should block archiving active emergencies and emit undo toast when archiving from modal (F13)', () => {
    const activeEmergency = sampleList[0];
    component.openProtocolDialog(activeEmergency);
    fixture.detectChanges();

    component.toggleArchiveSelectedEmergency();
    expect(dashboardServiceSpy.archiveEmergency).not.toHaveBeenCalled();
    expect(component.protocolActionError()).toContain('Aktive Notrufe');

    const completedEmergency = sampleList[1];
    component.openProtocolDialog(completedEmergency);
    fixture.detectChanges();

    component.toggleArchiveSelectedEmergency();
    expect(dashboardServiceSpy.archiveEmergency).toHaveBeenCalledWith(completedEmergency.id);
    expect(component.actionNotice()?.message).toContain(`#${completedEmergency.id}`);
    expect(component.actionNotice()?.undoEmergency?.id).toBe(completedEmergency.id);
  });

  it('should block closing protocol modal while saving or archiving (F31)', () => {
    const save$ = new Subject<Record<string, unknown>>();
    emergencyServiceSpy.saveProtocolById.and.returnValue(save$.asObservable());

    component.openProtocolDialog(sampleList[1]);
    component.startEditingProtocol();
    component.onProtocolChanged(makeProtocol({ id: 121, emergencyId: 21, address: 'Neu' }));
    component.saveSelectedProtocol();
    fixture.detectChanges();

    expect(component.isSavingProtocol()).toBeTrue();
    component.closeProtocolDialog();
    component.onEscapeKey();
    expect(component.isClosingProtocolModal()).toBeFalse();
    expect(component.selectedEmergency()?.id).toBe(21);

    save$.next({});
    save$.complete();
  });

  it('should reset typeFilter to all when switching to archive view without that type (F40)', () => {
    component.onTypeFilterChange('Sturz');
    expect(component.typeFilter()).toBe('Sturz');

    component.onArchiveFilterChange('archived');
    expect(component.typeFilter()).toBe('all');
    expect(component.filteredCompletedEmergencies().length).toBe(1);
  });

  it('should display #ID, active count badge, elapsed duration, Abgeschlossen label, and sortable history headers (F41)', () => {
    const el = fixture.nativeElement as HTMLElement;
    expect(el.textContent).toContain('#10');
    expect(el.querySelector('.active-count.has-active')?.textContent?.trim()).toBe('1');
    expect(el.textContent).toContain('12 Min.');

    component.setActiveTab('history');
    fixture.detectChanges();
    expect(el.textContent).toContain('#21');
    expect(el.textContent).toContain('Abgeschlossen');

    component.onArchiveFilterChange('all');
    fixture.detectChanges();
    component.toggleSort('handler');
    fixture.detectChanges();

    const rows = Array.from(el.querySelectorAll('.history-section tbody tr'));
    expect(rows[0].textContent).toContain('Anton Bauer');
    expect(rows[1].textContent).toContain('Bernd Kurz');

    const handlerHeader = el.querySelector('.history-section thead th.col-handler');
    expect(handlerHeader?.getAttribute('aria-sort')).toBe('ascending');
  });

  it('should keep undo/error notices persistent, pause timed info notices on hover/focus, and use dynamic aria-live (F42)', () => {
    jasmine.clock().install();
    jasmine.clock().mockDate(new Date(2026, 9, 26, 12, 0, 0));
    try {
      component.archiveEmergency(sampleList[1]);
      fixture.detectChanges();
      jasmine.clock().tick(15000);
      expect(component.actionNotice()).not.toBeNull();

      component.unarchiveEmergency({ ...sampleList[2] });
      fixture.detectChanges();
      expect(component.actionNotice()?.kind).toBe('info');

      const el = fixture.nativeElement as HTMLElement;
      const toast = el.querySelector('.action-toast');
      expect(toast?.getAttribute('aria-live')).toBe('polite');

      jasmine.clock().tick(3000);
      component.pauseNoticeTimer();
      jasmine.clock().tick(10000);
      expect(component.actionNotice()).not.toBeNull();

      component.resumeNoticeTimer();
      jasmine.clock().tick(2500);
      expect(component.actionNotice()).toBeNull();
    } finally {
      jasmine.clock().uninstall();
    }
  });

  it('should protect unsaved modal changes on beforeunload and in-app route deactivation banner (F43, F16)', () => {
    expect(component.canDeactivate()).toBeTrue();

    component.openProtocolDialog(sampleList[1]);
    component.startEditingProtocol();
    component.onProtocolChanged(makeProtocol({ id: 121, emergencyId: 21, address: 'Geändert' }));

    const unloadEvent = new Event('beforeunload', { cancelable: true }) as BeforeUnloadEvent;
    component.onBeforeUnload(unloadEvent);
    expect(unloadEvent.defaultPrevented).toBeTrue();

    const firstGuard$ = component.canDeactivate();
    expect(isObservable(firstGuard$)).toBeTrue();
    let firstResult: boolean | undefined;
    (firstGuard$ as Observable<boolean>).subscribe((res) => (firstResult = res));
    expect(component.showDiscardConfirm()).toBeTrue();
    component.cancelDiscardProtocolChanges();
    expect(firstResult).toBeFalse();
    expect(component.hasUnsavedChanges()).toBeTrue();

    const secondGuard$ = component.canDeactivate();
    let secondResult: boolean | undefined;
    (secondGuard$ as Observable<boolean>).subscribe((res) => (secondResult = res));
    component.confirmDiscardProtocolChanges();
    expect(secondResult).toBeTrue();
    expect(component.hasUnsavedChanges()).toBeFalse();
  });

  it('should block PDF export from modal while unsaved changes exist (F44)', () => {
    component.openProtocolDialog(sampleList[1]);
    component.startEditingProtocol();
    component.onProtocolChanged(makeProtocol({ id: 121, emergencyId: 21, description: 'Entwurf' }));
    fixture.detectChanges();

    // Bearbeiten-Modus blendet Export/Archiv aus (F16) und sperrt Direktaufruf bei ungespeicherten Änderungen
    component.cancelEditingProtocol();
    expect(component.showDiscardConfirm()).toBeTrue();
    component.cancelDiscardProtocolChanges();

    component.exportEmergencyPdf(sampleList[1]);
    expect(pdfExportServiceSpy.exportProtocol).not.toHaveBeenCalled();
    expect(component.protocolActionError()).toContain('speichern');
  });

  it('should sync open selectedEmergency on refresh, render skeleton aria-hidden, and show empty archive state (F64, F17)', () => {
    component.openProtocolDialog(sampleList[1]);
    fixture.detectChanges();

    const updated = {
      ...sampleList[1],
      handlerName: 'Aktualisiert',
    };
    dashboardServiceSpy.getEmergencies.and.returnValue(of([sampleList[0], updated, sampleList[2]]));
    component.loadEmergencies(true);
    expect(component.selectedEmergency()?.handlerName).toBe('Aktualisiert');

    const el = fixture.nativeElement as HTMLElement;
    component.setActiveTab('history');
    fixture.detectChanges();
    expect(el.querySelector('.history-section .incident-link')).toBeTruthy();
    const addrEl = el.querySelector('.history-section .incident-address');
    expect(addrEl?.getAttribute('title')).toBe('Landstraße 5, 1030 Wien');

    dashboardServiceSpy.getEmergencies.and.returnValue(of([sampleList[0], sampleList[1]]));
    component.loadEmergencies(true);
    component.onArchiveFilterChange('archived');
    fixture.detectChanges();
    expect(el.querySelector('.empty-filtered')?.textContent).toContain(
      'Keine archivierten Notrufe vorhanden.',
    );

    component.loading.set(true);
    fixture.detectChanges();
    expect(el.querySelector('.skeleton-tabs')).toBeTruthy();
    expect(el.querySelector('.skeleton-toolbar')).toBeTruthy();
    expect(el.querySelector('table.emergency-table')?.getAttribute('aria-hidden')).toBe('true');
  });

  it('should render active triage strip without checkboxes/PDF/Aktiv pill and highlight unassigned & own emergencies (F2, F5, F13)', () => {
    const unassignedActive = makeEmergency({
      id: 11,
      status: 'Active',
      startedAt: new Date(Date.now() - 5 * 60_000).toISOString(),
      endedAt: null,
      emergencyType: null,
      handlerName: null,
      address: 'Brandmairstraße 42, 4642 Sattledt',
    });
    dashboardServiceSpy.getEmergencies.and.returnValue(of([sampleList[0], unassignedActive, sampleList[1]]));
    component.loadEmergencies(true);
    fixture.detectChanges();

    const el = fixture.nativeElement as HTMLElement;
    const activeSection = el.querySelector('.active-section')!;
    expect(activeSection.querySelectorAll('.triage-row').length).toBe(2);
    expect(activeSection.querySelector('input[type="checkbox"]')).toBeNull();
    expect(activeSection.querySelector('.pdf-btn')).toBeNull();
    expect(activeSection.querySelector('.active-status')).toBeNull();
    expect(activeSection.querySelector('.handler-pill.is-unassigned')).toBeTruthy();
    expect(activeSection.querySelector('.handler-pill.is-own')?.textContent).toContain('Clara Huber (Du)');
  });

  it('should promote address when emergencyType is missing and show subtle Einsatzart offen tag (F3)', () => {
    const noTypeActive = makeEmergency({
      id: 12,
      status: 'Active',
      startedAt: new Date(Date.now() - 3 * 60_000).toISOString(),
      endedAt: null,
      emergencyType: null,
      handlerName: null,
      address: 'Brandmairstraße 42, 4642 Sattledt',
    });
    dashboardServiceSpy.getEmergencies.and.returnValue(of([noTypeActive]));
    component.loadEmergencies(true);
    fixture.detectChanges();

    const el = fixture.nativeElement as HTMLElement;
    const headline = el.querySelector('.active-section .incident-title')?.textContent?.trim();
    expect(headline).toBe('Brandmairstraße 42, 4642 Sattledt');
    expect(el.querySelector('.active-section .tag-type-open')?.textContent?.trim()).toBe('Einsatzart offen');
    expect(el.textContent).not.toContain('Einsatzart nicht erfasst');
  });

  it('should highlight stale active emergencies (>=2h), show completed duration, and handle open end times (F4)', () => {
    const staleActive = makeEmergency({
      id: 13,
      status: 'Active',
      startedAt: new Date(Date.now() - 195 * 60_000).toISOString(),
      endedAt: null,
      emergencyType: 'Sturz',
      handlerName: 'erik',
    });
    const openEndCompleted = makeEmergency({
      id: 24,
      status: 'Completed',
      startedAt: '2026-10-26T15:14:00.000Z',
      endedAt: null,
      emergencyType: 'Atemnot',
    });
    dashboardServiceSpy.getEmergencies.and.returnValue(of([staleActive, sampleList[1], openEndCompleted]));
    component.loadEmergencies(true);
    fixture.detectChanges();

    const el = fixture.nativeElement as HTMLElement;
    // Lange offene (>2 Std.) starten eingeklappt und werden nach Aufklappen sichtbar
    expect(el.querySelector('#stale-active-list')).toBeNull();
    component.toggleStaleGroup();
    fixture.detectChanges();
    expect(el.querySelector('.triage-row.is-stale .stale-chip')?.textContent?.trim()).toBe('Lange offen');

    component.setActiveTab('history');
    fixture.detectChanges();
    expect(el.querySelector('.history-section')?.textContent).toContain('20 Min.');
    expect(el.querySelector('.history-section')?.textContent).toContain('Ende offen');
    expect(el.querySelector('.history-section')?.textContent).not.toContain('– –');
  });

  it('should filter and sort active triage emergencies via quick-filter chips (F6)', () => {
    const unassignedActive = makeEmergency({
      id: 14,
      status: 'Active',
      startedAt: new Date(Date.now() - 2 * 60_000).toISOString(),
      endedAt: null,
      handlerName: null,
    });
    const staleActive = makeEmergency({
      id: 15,
      status: 'Active',
      startedAt: new Date(Date.now() - 180 * 60_000).toISOString(),
      endedAt: null,
      handlerName: 'Max',
    });
    dashboardServiceSpy.getEmergencies.and.returnValue(of([sampleList[0], unassignedActive, staleActive]));
    component.loadEmergencies(true);
    fixture.detectChanges();

    expect(component.filteredActiveEmergencies()[0].id).toBe(14);
    component.onActiveFilterChange('mine');
    expect(component.filteredActiveEmergencies().map((e) => e.id)).toEqual([10]);
    component.onActiveFilterChange('stale');
    expect(component.filteredActiveEmergencies().map((e) => e.id)).toEqual([15]);
  });

  it('should support keyboard shortcuts (/, 1, 2, R) and batch archive completed selections (F15)', () => {
    jasmine.clock().install();
    try {
      component.onKeyDown(new KeyboardEvent('keydown', { key: '2' }));
      fixture.detectChanges();
      expect(component.activeTab()).toBe('history');

      component.onKeyDown(new KeyboardEvent('keydown', { key: '1' }));
      fixture.detectChanges();
      expect(component.activeTab()).toBe('active');

      // '/' wechselt auf Einsatzverlauf und fokussiert das Suchfeld
      component.onKeyDown(new KeyboardEvent('keydown', { key: '/' }));
      fixture.detectChanges();
      expect(component.activeTab()).toBe('history');
      const searchEl = fixture.nativeElement.querySelector('input[type="search"]') as HTMLInputElement;
      const focusSpy = spyOn(searchEl, 'focus');
      jasmine.clock().tick(0);
      expect(focusSpy).toHaveBeenCalled();

      const initialCalls = dashboardServiceSpy.getEmergencies.calls.count();
      component.onKeyDown(new KeyboardEvent('keydown', { key: 'r' }));
      expect(dashboardServiceSpy.getEmergencies.calls.count()).toBe(initialCalls + 1);

      component.toggleSelection(21);
      fixture.detectChanges();
      component.archiveSelectedEmergencies();
      expect(dashboardServiceSpy.archiveEmergency).toHaveBeenCalledWith(21);
      expect(component.emergencies().find((e) => e.id === 21)?.isArchived).toBeTrue();
    } finally {
      jasmine.clock().uninstall();
    }
  });

  it('should open active emergencies directly in edit mode and simplify editing modal header (F16)', () => {
    component.openProtocolDialog(sampleList[0]);
    fixture.detectChanges();

    expect(component.isEditingProtocol()).toBeTrue();
    const el = fixture.nativeElement as HTMLElement;
    expect(el.querySelector('.modal-header .btn-export-pdf')).toBeNull();
    expect(el.querySelector('.modal-header .btn-archive-protocol')).toBeNull();
    expect(el.querySelector('.modal-header .btn-save-changes')).toBeTruthy();
  });

  it('should show inline retry button on failed row archive error toast (F20)', () => {
    dashboardServiceSpy.archiveEmergency.and.returnValues(
      throwError(() => new Error('500')),
      of(void 0),
    );

    component.archiveEmergency(sampleList[1], new Event('click'));
    fixture.detectChanges();

    const el = fixture.nativeElement as HTMLElement;
    const retryBtn = el.querySelector('.action-toast.is-error .toast-undo-btn') as HTMLButtonElement;
    expect(retryBtn?.textContent?.trim()).toBe('Erneut versuchen');

    retryBtn.click();
    fixture.detectChanges();
    expect(dashboardServiceSpy.archiveEmergency).toHaveBeenCalledTimes(2);
  });

  it('should default to history tab when zero active emergencies exist and switch tabs cleanly via role="tab"', () => {
    dashboardServiceSpy.getEmergencies.and.returnValue(of([sampleList[1], sampleList[2]]));
    const freshFixture = TestBed.createComponent(Dashboard);
    freshFixture.detectChanges();

    expect(freshFixture.componentInstance.activeTab()).toBe('history');
    const el = freshFixture.nativeElement as HTMLElement;
    const activeTabBtn = el.querySelector('#tab-active[role="tab"]') as HTMLButtonElement;
    activeTabBtn.click();
    freshFixture.detectChanges();
    expect(freshFixture.componentInstance.activeTab()).toBe('active');
    expect(el.querySelector('.active-empty-ready')).toBeTruthy();
    freshFixture.destroy();
  });

  it('should collapse stale active emergencies (>2h) by default and provide header live/unassigned jump buttons', () => {
    const freshActive = makeEmergency({
      id: 31,
      status: 'Active',
      startedAt: new Date(Date.now() - 8 * 60_000).toISOString(),
      endedAt: null,
      emergencyType: 'Atemnot',
      handlerName: null,
    });
    const staleOne = makeEmergency({
      id: 32,
      status: 'Active',
      startedAt: new Date(Date.now() - 180 * 60_000).toISOString(),
      endedAt: null,
      emergencyType: 'Sturz',
      handlerName: 'erik',
    });
    dashboardServiceSpy.getEmergencies.and.returnValue(of([freshActive, staleOne, sampleList[1]]));
    component.loadEmergencies(true);
    fixture.detectChanges();

    const el = fixture.nativeElement as HTMLElement;
    expect(el.querySelectorAll('#panel-active > .active-triage-surface .triage-row').length).toBe(1);
    const toggleBtn = el.querySelector('.stale-group-toggle') as HTMLButtonElement;
    expect(toggleBtn.getAttribute('aria-expanded')).toBe('false');
    expect(el.querySelector('#stale-active-list')).toBeNull();

    // Header Unbetreut-Button springt auf Aktive Einsätze mit Unbetreut-Filter
    component.setActiveTab('history');
    fixture.detectChanges();
    const alertJumpBtn = el.querySelector('.header-live-alert') as HTMLButtonElement;
    expect(alertJumpBtn.textContent).toContain('1 unbetreut');
    alertJumpBtn.click();
    fixture.detectChanges();
    expect(component.activeTab()).toBe('active');
    expect(component.activeFilter()).toBe('unassigned');

    // Aufklappen der Lange-offen-Gruppe
    component.onActiveFilterChange('all');
    fixture.detectChanges();
    (el.querySelector('.stale-group-toggle') as HTMLButtonElement).click();
    fixture.detectChanges();
    expect(el.querySelector('#stale-active-list')).toBeTruthy();
    expect(el.querySelectorAll('#stale-active-list .triage-row').length).toBe(1);
  });
});
