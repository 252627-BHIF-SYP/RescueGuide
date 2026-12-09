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
    expect(el.querySelector('#panel-active table.emergency-table')).toBeTruthy();
    component.setActiveTab('history');
    fixture.detectChanges();
    expect(el.querySelector('#panel-history table.emergency-table')).toBeTruthy();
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

  it('should display #ID, active count, elapsed duration, Abgeschlossen/Archiviert only, and static table headers', () => {
    const el = fixture.nativeElement as HTMLElement;
    expect(el.textContent).toContain('#10');
    expect(el.querySelector('#tab-active .tab-count')?.textContent?.trim()).toBe('1');
    expect(el.textContent).toContain('12 Min.');
    expect(el.querySelectorAll('#panel-active thead .sort-header-btn').length).toBe(0);
    expect(el.querySelector('#panel-active thead th[aria-sort]')).toBeNull();
    const activeSegButtons = Array.from(el.querySelectorAll('#panel-active .archive-segmented .seg-btn')).map((b) =>
      b.textContent?.trim(),
    );
    expect(activeSegButtons.length).toBe(3);
    expect(activeSegButtons[0]).toContain('Alle');

    component.setActiveTab('history');
    fixture.detectChanges();
    expect(el.textContent).toContain('#21');
    expect(el.textContent).toContain('Abgeschlossen');
    expect(el.querySelectorAll('#panel-history thead .sort-header-btn').length).toBe(0);
    expect(el.querySelector('#panel-history thead th[aria-sort]')).toBeNull();

    const historySegButtons = Array.from(el.querySelectorAll('#panel-history .archive-segmented .seg-btn')).map((b) =>
      b.textContent?.trim(),
    );
    expect(historySegButtons.length).toBe(2);
    expect(historySegButtons.some((label) => label?.startsWith('Alle'))).toBeFalse();
    expect(historySegButtons[0]).toContain('Abgeschlossen');
    expect(historySegButtons[1]).toContain('Archiviert');

    component.onArchiveFilterChange('archived');
    fixture.detectChanges();
    const rows = Array.from(el.querySelectorAll('.history-section tbody tr'));
    expect(rows.length).toBe(1);
    expect(rows[0].textContent).toContain('#22');
    expect(rows[0].textContent).toContain('Anton Bauer');
  });

  it('should auto-dismiss info, undo, and error notices after timeout, pause on hover/focus, and use dynamic aria-live (F42)', () => {
    jasmine.clock().install();
    jasmine.clock().mockDate(new Date(2026, 9, 26, 12, 0, 0));
    try {
      // Undo-Toast verschwindet automatisch nach 8s
      component.archiveEmergency(sampleList[1]);
      fixture.detectChanges();
      jasmine.clock().tick(4000);
      expect(component.actionNotice()).not.toBeNull();
      jasmine.clock().tick(4000);
      expect(component.actionNotice()).toBeNull();

      // Info-Toast (5s) pausiert bei Hover/Focus und läuft danach weiter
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

      // Fehler-Toast verschwindet ebenfalls automatisch nach 8s (und pausiert bei Hover)
      dashboardServiceSpy.archiveEmergency.and.returnValue(throwError(() => new Error('500')));
      component.archiveEmergency(sampleList[1], new Event('click'));
      fixture.detectChanges();
      expect(component.actionNotice()?.kind).toBe('error');
      jasmine.clock().tick(8000);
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
    expect(el.querySelector('.history-section .incident-title')).toBeTruthy();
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

  it('should render unified active table without checkboxes/PDF and highlight unassigned & own emergencies', () => {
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
    const activeSection = el.querySelector('#panel-active')!;
    expect(activeSection.querySelectorAll('tbody tr.emergency-row').length).toBe(2);
    expect(activeSection.querySelector('input[type="checkbox"]')).toBeNull();
    expect(activeSection.querySelector('.pdf-btn')).toBeNull();
    expect(activeSection.querySelector('.col-id .incident-id')?.textContent).toContain('#');
    expect(activeSection.querySelector('.cell-value.is-unassigned')?.textContent?.trim()).toBe('Nicht zugewiesen');
    expect(activeSection.querySelector('.handler-self')?.textContent?.trim()).toBe('(Du)');
  });

  it('should display consistent Nicht klassifiziert and Kein Standort labels without headline duplication', () => {
    const noTypeWithAddr = makeEmergency({
      id: 12,
      status: 'Active',
      startedAt: new Date(Date.now() - 3 * 60_000).toISOString(),
      endedAt: null,
      emergencyType: null,
      handlerName: null,
      address: 'Brandmairstraße 42, 4642 Sattledt',
    });
    const noTypeNoAddr = makeEmergency({
      id: 13,
      status: 'Active',
      startedAt: new Date(Date.now() - 4 * 60_000).toISOString(),
      endedAt: null,
      emergencyType: null,
      handlerName: null,
      address: null,
    });
    dashboardServiceSpy.getEmergencies.and.returnValue(of([noTypeWithAddr, noTypeNoAddr]));
    component.loadEmergencies(true);
    fixture.detectChanges();

    const el = fixture.nativeElement as HTMLElement;
    const titles = Array.from(el.querySelectorAll('#panel-active .incident-title.is-unclassified')).map((n) =>
      n.textContent?.trim(),
    );
    const addresses = Array.from(el.querySelectorAll('#panel-active .incident-address')).map((n) =>
      n.textContent?.trim(),
    );
    expect(titles).toEqual(['Nicht klassifiziert', 'Nicht klassifiziert']);
    expect(addresses).toEqual(['Brandmairstraße 42, 4642 Sattledt', 'Kein Standort']);
    expect(el.textContent).not.toContain('Notruf #');
    expect(el.textContent).not.toContain('Einsatzart offen');
  });

  it('should format compact multi-day and exact-hour durations, completed durations, and open end times', () => {
    const fixedNow = new Date('2026-12-09T12:00:00.000Z').getTime();
    component.nowMs.set(fixedNow);
    const multiDayActive = makeEmergency({
      id: 14,
      status: 'Active',
      startedAt: new Date(fixedNow - (5 * 1440 + 6 * 60) * 60_000).toISOString(),
      endedAt: null,
      emergencyType: 'Sturz',
      handlerName: 'erik',
    });
    const exactTwoHours = makeEmergency({
      id: 15,
      status: 'Active',
      startedAt: new Date(fixedNow - 120 * 60_000).toISOString(),
      endedAt: null,
      emergencyType: 'Atemnot',
      handlerName: 'erik',
    });
    const openEndCompleted = makeEmergency({
      id: 24,
      status: 'Completed',
      startedAt: '2026-10-26T15:14:00.000Z',
      endedAt: null,
      emergencyType: 'Atemnot',
    });
    dashboardServiceSpy.getEmergencies.and.returnValue(of([multiDayActive, exactTwoHours, sampleList[1], openEndCompleted]));
    component.loadEmergencies(true);
    component.nowMs.set(fixedNow);
    fixture.detectChanges();

    expect(component.getTimeframe(multiDayActive).primary).toBe('5 T, 6 Std.');
    expect(component.getTimeframe(exactTwoHours).primary).toBe('2 Std.');
    expect(component.getTimeframe(multiDayActive).fullTooltip).toContain('126 Std. 0 Min.');

    component.setActiveTab('history');
    fixture.detectChanges();
    const el = fixture.nativeElement as HTMLElement;
    expect(el.querySelector('.history-section')?.textContent).toContain('20 Min.');
    expect(el.querySelector('.history-section')?.textContent).toContain('Ende offen');
    expect(el.querySelector('.history-section')?.textContent).not.toContain('– –');
  });

  it('should filter active emergencies by assignment, duration, search query, and paginate active rows', () => {
    const fixedNow = new Date('2026-12-09T12:00:00.000Z').getTime();
    const under30m = makeEmergency({
      id: 16,
      status: 'Active',
      startedAt: new Date(fixedNow - 15 * 60_000).toISOString(),
      endedAt: null,
      handlerName: null,
      emergencyType: 'Verbrennung',
    });
    const under2h = makeEmergency({
      id: 17,
      status: 'Active',
      startedAt: new Date(fixedNow - 75 * 60_000).toISOString(),
      endedAt: null,
      handlerName: 'Clara Huber',
      emergencyType: 'Sturz',
    });
    const over24h = makeEmergency({
      id: 18,
      status: 'Active',
      startedAt: new Date(fixedNow - 1500 * 60_000).toISOString(),
      endedAt: null,
      handlerName: 'Max',
      emergencyType: 'Atemnot',
    });
    const extra1 = makeEmergency({ id: 19, status: 'Active', startedAt: new Date(fixedNow - 10 * 60_000).toISOString(), endedAt: null });
    const extra2 = makeEmergency({ id: 20, status: 'Active', startedAt: new Date(fixedNow - 20 * 60_000).toISOString(), endedAt: null });
    const extra3 = makeEmergency({ id: 23, status: 'Active', startedAt: new Date(fixedNow - 25 * 60_000).toISOString(), endedAt: null });

    dashboardServiceSpy.getEmergencies.and.returnValue(of([under30m, under2h, over24h, extra1, extra2, extra3, sampleList[1]]));
    component.loadEmergencies(true);
    component.nowMs.set(fixedNow);
    fixture.detectChanges();

    // Neueste zuerst sortiert
    expect(component.sortedActiveEmergencies().map((e) => e.id)).toEqual([19, 16, 20, 23, 17, 18]);

    // Paginator im Aktive-Tab
    const el = fixture.nativeElement as HTMLElement;
    expect(el.querySelector('#panel-active .table-paginator')).toBeTruthy();
    component.onActivePageSizeChange(5);
    fixture.detectChanges();
    expect(component.pagedActiveEmergencies().length).toBe(5);
    expect(component.activePageRangeLabel()).toBe('1–5 von 6');
    component.goToActivePage(2);
    fixture.detectChanges();
    expect(component.pagedActiveEmergencies().map((e) => e.id)).toEqual([18]);
    expect(component.activePageRangeLabel()).toBe('6–6 von 6');

    component.onActiveAssignmentChange('mine');
    expect(component.safeActiveCurrentPage()).toBe(1);
    expect(component.sortedActiveEmergencies().map((e) => e.id)).toEqual([17]);

    component.onActiveAssignmentChange('unassigned');
    expect(component.sortedActiveEmergencies().map((e) => e.id)).toEqual([16]);

    component.onActiveAssignmentChange('all');
    component.onActiveDurationChange('under30m');
    expect(component.sortedActiveEmergencies().map((e) => e.id)).toEqual([19, 16, 20, 23]);

    component.onActiveDurationChange('under2h');
    expect(component.sortedActiveEmergencies().map((e) => e.id)).toEqual([19, 16, 20, 23, 17]);

    component.onActiveDurationChange('over2h');
    expect(component.sortedActiveEmergencies().map((e) => e.id)).toEqual([18]);

    component.onActiveDurationChange('over24h');
    expect(component.sortedActiveEmergencies().map((e) => e.id)).toEqual([18]);

    component.resetActiveFilters();
    fixture.detectChanges();
    const activeResetBtn = el.querySelector('#panel-active .btn-reset-filters') as HTMLButtonElement;
    expect(activeResetBtn).toBeTruthy();
    expect(activeResetBtn.disabled).toBeTrue();

    component.onActiveSearchInput('#17');
    fixture.detectChanges();
    expect(component.sortedActiveEmergencies().map((e) => e.id)).toEqual([17]);
    expect(activeResetBtn.disabled).toBeFalse();

    activeResetBtn.click();
    fixture.detectChanges();
    expect(activeResetBtn.disabled).toBeTrue();
    expect(component.activeSearchQuery()).toBe('');

    component.setActiveTab('history');
    fixture.detectChanges();
    const historyResetBtn = el.querySelector('#panel-history .btn-reset-filters') as HTMLButtonElement;
    expect(historyResetBtn).toBeTruthy();
    expect(historyResetBtn.disabled).toBeTrue();
    component.onDateFilterChange('today');
    fixture.detectChanges();
    expect(historyResetBtn.disabled).toBeFalse();
    historyResetBtn.click();
    fixture.detectChanges();
    expect(historyResetBtn.disabled).toBeTrue();
  });

  it('should support keyboard shortcuts (/, 1, 2, R) on the active tab and batch archive completed selections (F15)', () => {
    // '/' fokussiert im aktiven Tab direkt das aktive Suchfeld
    const activeSearchEl = fixture.nativeElement.querySelector('#panel-active input[type="search"]') as HTMLInputElement;
    const activeFocusSpy = spyOn(activeSearchEl, 'focus');
    component.onKeyDown(new KeyboardEvent('keydown', { key: '/' }));
    expect(component.activeTab()).toBe('active');
    expect(activeFocusSpy).toHaveBeenCalled();

    component.onKeyDown(new KeyboardEvent('keydown', { key: '2' }));
    fixture.detectChanges();
    expect(component.activeTab()).toBe('history');

    const historySearchEl = fixture.nativeElement.querySelector('#panel-history input[type="search"]') as HTMLInputElement;
    const historyFocusSpy = spyOn(historySearchEl, 'focus');
    component.onKeyDown(new KeyboardEvent('keydown', { key: '/' }));
    expect(component.activeTab()).toBe('history');
    expect(historyFocusSpy).toHaveBeenCalled();

    component.onKeyDown(new KeyboardEvent('keydown', { key: '1' }));
    fixture.detectChanges();
    expect(component.activeTab()).toBe('active');

    // ArrowRight / ArrowLeft wechseln zwischen den beiden Tabs (außerhalb und innerhalb der Tablist)
    component.onKeyDown(new KeyboardEvent('keydown', { key: 'ArrowRight' }));
    fixture.detectChanges();
    expect(component.activeTab()).toBe('history');

    component.onKeyDown(new KeyboardEvent('keydown', { key: 'ArrowLeft' }));
    fixture.detectChanges();
    expect(component.activeTab()).toBe('active');

    // In der Tablist schaltet ArrowRight um und verschiebt den Fokus auf den neuen Tab-Button
    const tabActiveEl = fixture.nativeElement.querySelector('#tab-active') as HTMLButtonElement;
    const tabHistoryEl = fixture.nativeElement.querySelector('#tab-history') as HTMLButtonElement;
    const tabHistoryFocusSpy = spyOn(tabHistoryEl, 'focus');
    const inTabEvent = new KeyboardEvent('keydown', { key: 'ArrowRight' });
    Object.defineProperty(inTabEvent, 'target', { value: tabActiveEl });
    component.onKeyDown(inTabEvent);
    fixture.detectChanges();
    expect(component.activeTab()).toBe('history');
    expect(tabHistoryFocusSpy).toHaveBeenCalled();

    // Innerhalb eines Eingabefelds bleiben ArrowLeft/ArrowRight für den Cursor erhalten
    const insideInputEvent = new KeyboardEvent('keydown', { key: 'ArrowLeft' });
    Object.defineProperty(insideInputEvent, 'target', { value: historySearchEl });
    component.onKeyDown(insideInputEvent);
    expect(component.activeTab()).toBe('history');

    const initialCalls = dashboardServiceSpy.getEmergencies.calls.count();
    component.onKeyDown(new KeyboardEvent('keydown', { key: 'r' }));
    expect(dashboardServiceSpy.getEmergencies.calls.count()).toBe(initialCalls + 1);

    component.toggleSelection(21);
    fixture.detectChanges();
    component.archiveSelectedEmergencies();
    expect(dashboardServiceSpy.archiveEmergency).toHaveBeenCalledWith(21);
    expect(component.emergencies().find((e) => e.id === 21)?.isArchived).toBeTrue();
  });

  it('should open read-only protocol view on row dblclick for active & history rows and open edit mode via direct edit button', () => {
    const el = fixture.nativeElement as HTMLElement;

    // 1. Doppelklick auf aktive Zeile -> öffnet normale Protokoll-Leseansicht mit "Protokoll bearbeiten"-Button
    const activeRow = el.querySelector('#panel-active tbody tr.emergency-row') as HTMLTableRowElement;
    activeRow.dispatchEvent(new MouseEvent('dblclick', { bubbles: true }));
    fixture.detectChanges();

    expect(component.selectedEmergency()?.id).toBe(10);
    expect(component.isEditingProtocol()).toBeFalse();
    expect(el.querySelector('.modal-header .btn-edit-protocol')).toBeTruthy();
    component.closeProtocolDialog(true);
    fixture.detectChanges();

    // 2. Direkter Bearbeiten-Button im aktiven Tab -> öffnet direkt im Bearbeitungsmodus mit vereinfachtem Header
    const activeEditBtn = el.querySelector('#panel-active tbody .row-action-link') as HTMLButtonElement;
    expect(activeEditBtn.textContent).toContain('Bearbeiten');
    activeEditBtn.click();
    fixture.detectChanges();

    expect(component.selectedEmergency()?.id).toBe(10);
    expect(component.isEditingProtocol()).toBeTrue();
    expect(el.querySelector('.modal-header .btn-export-pdf')).toBeNull();
    expect(el.querySelector('.modal-header .btn-archive-protocol')).toBeNull();
    expect(el.querySelector('.modal-header .btn-save-changes')).toBeTruthy();
    component.closeProtocolDialog(true);
    fixture.detectChanges();

    // 3. Verlauf: Doppelklick auf Checkbox öffnet NICHT das Protokoll; Doppelklick auf Zeile öffnet Leseansicht
    component.setActiveTab('history');
    fixture.detectChanges();
    const openSpy = spyOn(component, 'openProtocolDialog').and.callThrough();
    const checkbox = el.querySelector('#panel-history tbody input[type="checkbox"]') as HTMLInputElement;
    checkbox.dispatchEvent(new MouseEvent('dblclick', { bubbles: true }));
    expect(openSpy).not.toHaveBeenCalled();

    const historyRow = el.querySelector('#panel-history tbody tr.emergency-row') as HTMLTableRowElement;
    historyRow.dispatchEvent(new MouseEvent('dblclick', { bubbles: true }));
    fixture.detectChanges();
    expect(component.selectedEmergency()?.id).toBe(21);
    expect(component.isEditingProtocol()).toBeFalse();
    expect(el.querySelector('.modal-header .btn-edit-protocol')).toBeTruthy();
    component.closeProtocolDialog(true);
    fixture.detectChanges();

    // 4. Verlauf: direkter Bearbeiten-Icon-Button öffnet direkt im Bearbeitungsmodus
    const historyEditBtn = el.querySelector('#panel-history tbody .row-icon-btn.edit-icon-btn') as HTMLButtonElement;
    historyEditBtn.click();
    fixture.detectChanges();
    expect(component.selectedEmergency()?.id).toBe(21);
    expect(component.isEditingProtocol()).toBeTrue();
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

  it('should provide header unassigned alert jump button without live-sync pill or redundant section heading', () => {
    const unassignedActive = makeEmergency({
      id: 31,
      status: 'Active',
      startedAt: new Date(Date.now() - 8 * 60_000).toISOString(),
      endedAt: null,
      emergencyType: 'Atemnot',
      handlerName: null,
    });
    dashboardServiceSpy.getEmergencies.and.returnValue(of([unassignedActive, sampleList[1]]));
    component.loadEmergencies(true);
    fixture.detectChanges();

    const el = fixture.nativeElement as HTMLElement;
    expect(el.querySelector('.live-sync-pill')).toBeNull();
    expect(el.querySelector('.header-live-status')).toBeNull();
    expect(el.querySelector('.sync-status')).toBeTruthy();

    component.setActiveTab('history');
    fixture.detectChanges();
    expect(el.querySelector('#panel-history .section-title h2')).toBeNull();

    const alertJumpBtn = el.querySelector('.header-unassigned-alert') as HTMLButtonElement;
    expect(alertJumpBtn.textContent).toContain('1 unbetreut');
    alertJumpBtn.click();
    fixture.detectChanges();
    expect(component.activeTab()).toBe('active');
    expect(component.activeAssignmentFilter()).toBe('unassigned');
  });

  it('should render selection bar inside history panel above bottom stack and remove unarchived id from selection (B2, B4)', () => {
    component.setActiveTab('history');
    component.onArchiveFilterChange('archived');
    component.toggleSelection(22);
    fixture.detectChanges();

    const el = fixture.nativeElement as HTMLElement;
    expect(el.querySelector('#panel-history > .selection-bar')).toBeTruthy();
    expect(el.querySelector('.dashboard-bottom-stack .selection-bar')).toBeNull();

    component.unarchiveEmergency(sampleList[2]);
    fixture.detectChanges();
    expect(component.selectedIds().has(22)).toBeFalse();
  });

  it('should normalize null/string protocol fields, surface modal PDF errors inline, and track concurrent row actions per ID (B3, B5, B7, B9, B10)', () => {
    // B3: String "0" + null-Felder vom Backend vs. numerisches 0 lösen kein ungespeichertes Flag aus
    emergencyServiceSpy.getProtocolByEmergencyId.and.returnValue(
      of({
        id: 500,
        emergencyId: 21,
        type: null as unknown as string,
        callerName: null as unknown as string,
        callerType: null as unknown as string,
        callbackNumber: null as unknown as string,
        address: null as unknown as string,
        injuredCount: '0',
        description: null as unknown as string,
        dispatcherName: null as unknown as string,
        date: '2026-10-26',
        time: '10:00',
        alarmedRD: false,
        alarmedNA: false,
        alarmedPol: false,
        alarmedFW: false,
      }),
    );

    component.openProtocolDialog(sampleList[1], undefined, true);
    fixture.detectChanges();
    component.onProtocolChanged({ ...component.selectedProtocol()!, injuredCount: 0 });
    expect(component.hasUnsavedChanges()).toBeFalse();

    // B5: Fehler beim PDF-Export aus dem geöffneten Modal erscheint im Modal statt hinter Backdrop
    pdfExportServiceSpy.exportProtocol.and.returnValue(Promise.reject(new Error('PDF fail')));
    component.exportEmergencyPdf(sampleList[1]);
    return Promise.resolve().then(() => {
      expect(component.protocolActionError()).toContain('PDF-Export');
    }).then(() => {
      component.closeProtocolDialog(true);
      fixture.detectChanges();

      // B7: Parallele Zeilenaktionen auf unterschiedlichen IDs blockieren sich unabhängig
      const arch1$ = new Subject<void>();
      const arch2$ = new Subject<void>();
      dashboardServiceSpy.archiveEmergency.and.callFake((id: number) =>
        id === 21 ? arch1$.asObservable() : arch2$.asObservable(),
      );
      component.archiveEmergency(sampleList[1], new Event('click'));
      component.archiveEmergency({ ...sampleList[1], id: 29 }, new Event('click'));
      expect(component.isArchivingRow(21)).toBeTrue();
      expect(component.isArchivingRow(29)).toBeTrue();
      arch1$.next();
      arch1$.complete();
      expect(component.isArchivingRow(21)).toBeFalse();
      expect(component.isArchivingRow(29)).toBeTrue();
      arch2$.next();
      arch2$.complete();

      // B9: resetFilters belässt Archiv-Tab auf 'archived'
      component.setActiveTab('history');
      component.onArchiveFilterChange('archived');
      component.onDateFilterChange('today');
      component.resetFilters();
      expect(component.archiveFilter()).toBe('archived');
      expect(component.dateFilter()).toBe('all');

      // B10: Ladefehler bei direktem Bearbeiten-Start lässt Edit-Header aus und retryLoadProtocol stellt Edit-Modus her
      const retryProtocol = makeProtocol({ id: 901, emergencyId: 21 });
      emergencyServiceSpy.getProtocolByEmergencyId.and.returnValues(
        throwError(() => new Error('500')),
        of(retryProtocol),
      );
      component.openProtocolDialog(sampleList[1], undefined, true);
      fixture.detectChanges();
      expect(component.protocolLoadError()).toBeTruthy();
      expect(component.isEditingProtocol()).toBeFalse();

      component.retryLoadProtocol();
      fixture.detectChanges();
      expect(component.protocolLoadError()).toBe('');
      expect(component.isEditingProtocol()).toBeTrue();
    });
  });
});
