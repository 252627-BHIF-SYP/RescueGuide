import { TestBed, ComponentFixture } from '@angular/core/testing';
import { EmergencyChecklist } from './emergency-checklist';
import { provideHttpClient } from '@angular/common/http';
import { provideZonelessChangeDetection } from '@angular/core';
import { EmergencyProtocol, EmergencyService } from '../services/emergency.service';

describe('EmergencyChecklist', () => {
  let component: EmergencyChecklist;
  let fixture: ComponentFixture<EmergencyChecklist>;

  const mockProtocol: EmergencyProtocol = {
    id: 1,
    emergencyId: 101,
    type: 'Medizinischer Notfall',
    callerName: 'Max Mustermann',
    callerType: 'Ersthelfer',
    callbackNumber: '+43 123 456789',
    address: 'Hauptstraße 12, 1010 Wien',
    injuredCount: 2,
    description: 'Person gestürzt, bewusstlos',
    dispatcherName: 'Disponent Alpha',
    date: '2026-10-26',
    time: '14:30',
    alarmedRD: true,
    alarmedNA: false,
    alarmedPol: false,
    alarmedFW: false,
  };

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [EmergencyChecklist],
      providers: [provideZonelessChangeDetection(), provideHttpClient()],
    }).compileComponents();

    fixture = TestBed.createComponent(EmergencyChecklist);
    component = fixture.componentInstance;
    fixture.componentRef.setInput('emergencyData', { ...mockProtocol });
    fixture.detectChanges();
  });

  it('should create component', () => {
    expect(component).toBeTruthy();
  });

  it('should correctly detect filled fields (Issue 134)', () => {
    expect(component.isFilled('type')).toBeTrue();
    expect(component.isFilled('address')).toBeTrue();
    expect(component.isFilled('injuredCount')).toBeTrue();
    expect(component.isFilled('alarms')).toBeTrue();
    expect(component.isFilled('callerName')).toBeTrue();
    expect(component.isFilled('callbackNumber')).toBeTrue();
    expect(component.isFilled('description')).toBeTrue();

    // Check filled count
    expect(component.filledFieldsCount).toBe(7);
    expect(component.progressPercent).toBe(100);
  });

  it('should detect empty fields correctly (Issue 134)', () => {
    const emptyProtocol: EmergencyProtocol = {
      type: '',
      callerName: '',
      callerType: '',
      callbackNumber: '',
      address: '',
      injuredCount: '',
      description: '',
      dispatcherName: '',
      date: '',
      time: '',
      alarmedRD: false,
      alarmedNA: false,
      alarmedPol: false,
      alarmedFW: false,
    };
    fixture.componentRef.setInput('emergencyData', emptyProtocol);
    fixture.detectChanges();

    expect(component.isFilled('type')).toBeFalse();
    expect(component.isFilled('address')).toBeFalse();
    expect(component.isFilled('injuredCount')).toBeFalse();
    expect(component.isFilled('alarms')).toBeFalse();
    expect(component.isFilled('callerName')).toBeFalse();
    expect(component.filledFieldsCount).toBe(0);
    expect(component.progressPercent).toBe(0);
  });

  it('should toggle alarmed units immutably and count them (F9)', () => {
    const initial = component.emergencyData();
    expect(component.alarmedUnitsCount).toBe(1);

    const emitted: EmergencyProtocol[] = [];
    const sub = component.protocolChange.subscribe((val) => emitted.push(val));

    component.toggleAlarm('NA');
    expect(initial.alarmedNA).toBeFalse();
    expect(emitted.length).toBe(1);
    expect(emitted[0]).not.toBe(initial);
    expect(emitted[0].alarmedNA).toBeTrue();

    fixture.componentRef.setInput('emergencyData', emitted[0]);
    fixture.detectChanges();
    expect(component.emergencyData().alarmedNA).toBeTrue();
    expect(component.alarmedUnitsCount).toBe(2);

    component.toggleAlarm('NA');
    fixture.componentRef.setInput('emergencyData', emitted[1]);
    fixture.detectChanges();
    expect(component.emergencyData().alarmedNA).toBeFalse();
    expect(component.alarmedUnitsCount).toBe(1);

    sub.unsubscribe();
  });

  it('should render single triage sheet without status bar', () => {
    const compiled = fixture.nativeElement as HTMLElement;
    expect(compiled.querySelector('.protocol-sheet')).toBeTruthy();
    expect(compiled.querySelector('.protocol-status-bar')).toBeNull();
    expect(compiled.querySelector('.alarm-strip')).toBeTruthy();
    expect(compiled.querySelector('#address')).toBeTruthy();
    expect(compiled.querySelector('#description')).toBeTruthy();
  });

  it('should collapse caller details by default, toggle on click, and open when defaultShowDetails is true', () => {
    const compiled = fixture.nativeElement as HTMLElement;
    expect(compiled.querySelector('#caller-details-panel')).toBeNull();

    const toggleBtn = compiled.querySelector('.details-toggle-btn') as HTMLButtonElement;
    expect(toggleBtn).toBeTruthy();
    toggleBtn.click();
    fixture.detectChanges();
    expect(compiled.querySelector('#caller-details-panel')).toBeTruthy();

    fixture.componentRef.setInput('defaultShowDetails', true);
    fixture.detectChanges();
    expect(compiled.querySelector('#caller-details-panel')).toBeTruthy();
  });

  it('should not mark initial "Sonstiges" type as filled until explicitly confirmed (Issue 152)', () => {
    fixture.componentRef.setInput('emergencyData', {
      ...mockProtocol,
      id: 99,
      emergencyId: 202,
      type: 'Sonstiges',
    });
    fixture.detectChanges();

    expect(component.isFilled('type')).toBeFalse();
    expect(component.isUnconfirmedOther()).toBeTrue();

    component.onTypeSelection('Sonstiges');
    fixture.detectChanges();

    expect(component.isFilled('type')).toBeTrue();
    expect(component.isUnconfirmedOther()).toBeFalse();
  });

  it('should support 1-click type and 0/1/2/3+ injured controls with stepper immutably (Issue 153, F9, F26)', () => {
    const compiled = fixture.nativeElement as HTMLElement;
    const sub = component.protocolChange.subscribe((updated) => {
      fixture.componentRef.setInput('emergencyData', updated);
      fixture.detectChanges();
    });

    component.selectType('Brand');
    expect(component.emergencyData().type).toBe('Brand');
    expect(component.isTypeSelected('Brand')).toBeTrue();

    const presetButtons = Array.from(compiled.querySelectorAll('.preset-chip')) as HTMLButtonElement[];
    const preset2Btn = presetButtons.find((b) => b.textContent?.trim() === '2');
    expect(preset2Btn).toBeTruthy();
    preset2Btn!.click();

    expect(component.emergencyData().injuredCount).toBe(2);
    expect(component.isInjuredPresetActive(2)).toBeTrue();
    expect(compiled.querySelector('#injuredCount')).toBeNull();

    const moreBtn = compiled.querySelector('.preset-more') as HTMLButtonElement;
    expect(moreBtn).toBeTruthy();
    moreBtn.click();

    expect(component.emergencyData().injuredCount).toBe(3);
    expect(component.isInjuredMoreActive()).toBeTrue();
    expect(compiled.querySelector('#injuredCount')).toBeTruthy();

    component.stepInjuredCount(1);
    expect(component.emergencyData().injuredCount).toBe(4);
    component.stepInjuredCount(-1);
    expect(component.emergencyData().injuredCount).toBe(3);

    // Stepping below 3 must deactivate 3+ and activate chip 2 (F26)
    component.stepInjuredCount(-1);
    expect(component.emergencyData().injuredCount).toBe(2);
    expect(component.isInjuredMoreActive()).toBeFalse();
    expect(component.isInjuredPresetActive(2)).toBeTrue();
    expect(moreBtn.classList.contains('active')).toBeFalse();

    sub.unsubscribe();
  });

  it('should sanitize invalid injured count inputs and avoid orphaned labels (F26)', () => {
    const compiled = fixture.nativeElement as HTMLElement;
    const sub = component.protocolChange.subscribe((updated) => {
      fixture.componentRef.setInput('emergencyData', updated);
      fixture.detectChanges();
    });

    expect(compiled.querySelector('label[for="null"]')).toBeNull();
    expect(compiled.querySelector('#injuredLabel')).toBeTruthy();

    component.onInjuredInputChange('-5');
    expect(component.emergencyData().injuredCount).toBe(0);

    component.onInjuredInputChange('1.5');
    expect(component.emergencyData().injuredCount).toBe(1);

    component.onInjuredInputChange('e');
    expect(component.emergencyData().injuredCount).toBe('');

    sub.unsubscribe();
  });

  it('should apply the same green active background to clicked alarm chips as selected type chips', () => {
    const compiled = fixture.nativeElement as HTMLElement;
    const sub = component.protocolChange.subscribe((updated) => {
      fixture.componentRef.setInput('emergencyData', updated);
      fixture.detectChanges();
    });

    const selectedTypeChip = compiled.querySelector('.type-chip.selected') as HTMLElement;
    const naChip = compiled.querySelector('.alarm-chip.na') as HTMLButtonElement;
    const rdChip = compiled.querySelector('.alarm-chip.rd') as HTMLButtonElement;

    expect(selectedTypeChip).toBeTruthy();
    expect(naChip).toBeTruthy();
    expect(rdChip).toBeTruthy();
    expect(naChip.classList.contains('active')).toBeFalse();

    naChip.click();

    expect(naChip.classList.contains('active')).toBeTrue();
    expect(naChip.getAttribute('aria-pressed')).toBe('true');

    const typeBg = getComputedStyle(selectedTypeChip).backgroundColor;
    const naBg = getComputedStyle(naChip).backgroundColor;
    const rdBg = getComputedStyle(rdChip).backgroundColor;
    expect(naBg).toBe(typeBg);
    expect(rdBg).toBe(typeBg);

    sub.unsubscribe();
  });

  it('should render two-column modal layout when modalLayout is true (F13)', () => {
    fixture.componentRef.setInput('modalLayout', true);
    fixture.componentRef.setInput('defaultShowDetails', true);
    fixture.detectChanges();

    const compiled = fixture.nativeElement as HTMLElement;
    expect(compiled.querySelector('.protocol-form.is-modal-layout')).toBeTruthy();
    expect(compiled.querySelector('.modal-side-column .modal-details-card')).toBeTruthy();
    expect(compiled.querySelector('#caller-details-panel')).toBeTruthy();
  });

  it('should not mutate active EmergencyService session when syncActiveSession is false (F1)', () => {
    const emergencyService = TestBed.inject(EmergencyService);
    const updateSpy = spyOn(emergencyService, 'updateProtocol');
    const emitSpy = spyOn(component.protocolChange, 'emit');

    expect(component.syncActiveSession()).toBeFalse();
    component.onFieldChange();

    expect(updateSpy).not.toHaveBeenCalled();
    expect(emitSpy).toHaveBeenCalled();
  });

  it('should update active EmergencyService session when syncActiveSession is true (F1)', () => {
    const emergencyService = TestBed.inject(EmergencyService);
    const updateSpy = spyOn(emergencyService, 'updateProtocol');
    const emitSpy = spyOn(component.protocolChange, 'emit');

    fixture.componentRef.setInput('syncActiveSession', true);
    fixture.detectChanges();
    component.onFieldChange();

    expect(updateSpy).toHaveBeenCalled();
    expect(emitSpy).toHaveBeenCalled();
  });

  it('should render summary strip and static caller section without accordion toggle in modalLayout (Critique #4)', () => {
    fixture.componentRef.setInput('modalLayout', true);
    fixture.detectChanges();

    const compiled = fixture.nativeElement as HTMLElement;
    expect(compiled.querySelector('.protocol-summary-strip')).toBeTruthy();
    expect(compiled.querySelector('.details-toggle-btn')).toBeNull();
    expect(compiled.querySelector('#caller-details-panel.modal-details-open')).toBeTruthy();
    expect(compiled.querySelector('.history-empty-state')).toBeTruthy();
  });

  it('should render streamlined Read-Only Dossier without summary strip or form controls when readOnly is true (Critique #4)', () => {
    fixture.componentRef.setInput('modalLayout', true);
    fixture.componentRef.setInput('readOnly', true);
    fixture.componentRef.setInput('emergencyData', {
      ...mockProtocol,
      type: '',
      address: '',
      injuredCount: 0,
      callerName: '',
      callbackNumber: '',
      callerType: '',
      dispatcherName: '',
      description: '',
    });
    fixture.detectChanges();

    const compiled = fixture.nativeElement as HTMLElement;
    expect(compiled.querySelector('.dossier-grid')).toBeTruthy();
    expect(compiled.querySelector('.protocol-form')).toBeNull();
    expect(compiled.querySelector('.protocol-summary-strip')).toBeNull();
    const emptyValues = Array.from(compiled.querySelectorAll('.dossier-empty-val')).map((n) => n.textContent?.trim());
    expect(emptyValues).toContain('–');
  });

  it('should keep "Sonstiges" confirmed when opened in modalLayout (F28)', () => {
    fixture.componentRef.setInput('modalLayout', true);
    fixture.componentRef.setInput('emergencyData', {
      ...mockProtocol,
      id: 99,
      emergencyId: 202,
      type: 'Sonstiges',
    });
    fixture.detectChanges();

    expect(component.isUnconfirmedOther()).toBeFalse();
    expect(component.isTypeSelected('Sonstiges')).toBeTrue();
    expect(component.isFilled('type')).toBeTrue();
  });

  it('should omit description status badge and hide field checkmarks in modalLayout (reverted F29)', () => {
    fixture.componentRef.setInput('modalLayout', true);
    fixture.componentRef.setInput('defaultShowDetails', true);
    fixture.detectChanges();

    const compiled = fixture.nativeElement as HTMLElement;
    expect(compiled.querySelector('.description-group .field-status-badge')).toBeNull();

    const checkIcon = compiled.querySelector('.field-check-icon') as HTMLElement;
    expect(checkIcon).toBeTruthy();
    expect(getComputedStyle(checkIcon).display).toBe('none');
  });

  it('should replace datalist with 1-click callerType chips and render tel/copy actions for callbackNumber (F63)', () => {
    fixture.componentRef.setInput('defaultShowDetails', true);
    fixture.detectChanges();

    const compiled = fixture.nativeElement as HTMLElement;
    expect(compiled.querySelector('datalist')).toBeNull();

    const sub = component.protocolChange.subscribe((updated) => {
      fixture.componentRef.setInput('emergencyData', updated);
      fixture.detectChanges();
    });

    const chips = Array.from(compiled.querySelectorAll('.caller-type-chip')) as HTMLButtonElement[];
    expect(chips.length).toBeGreaterThanOrEqual(5);
    const zeugeChip = chips.find((c) => c.textContent?.trim() === 'Zeuge');
    expect(zeugeChip).toBeTruthy();
    zeugeChip!.click();
    expect(component.emergencyData().callerType).toBe('Zeuge');

    const telLink = compiled.querySelector('.callback-action-btn.is-call') as HTMLAnchorElement;
    expect(telLink).toBeTruthy();
    expect(telLink.getAttribute('href')).toBe('tel:+43123456789');

    const copyBtn = compiled.querySelector('button.callback-action-btn') as HTMLButtonElement;
    expect(copyBtn).toBeTruthy();

    sub.unsubscribe();
  });

  it('should safely render read-only dossier when backend protocol fields are null and surface copy errors (B1, B8)', () => {
    fixture.componentRef.setInput('modalLayout', true);
    fixture.componentRef.setInput('readOnly', true);
    fixture.componentRef.setInput('emergencyData', {
      id: 77,
      emergencyId: 77,
      type: null as unknown as string,
      callerName: null as unknown as string,
      callerType: null as unknown as string,
      callbackNumber: '+43 1234',
      address: null as unknown as string,
      injuredCount: null as unknown as string,
      description: null as unknown as string,
      dispatcherName: null as unknown as string,
      date: '2026-12-09',
      time: '12:00',
      alarmedRD: false,
      alarmedNA: false,
      alarmedPol: false,
      alarmedFW: false,
    });
    fixture.detectChanges();

    const compiled = fixture.nativeElement as HTMLElement;
    expect(compiled.querySelector('.dossier-numeric')?.textContent?.trim()).toBe('0');
    expect(compiled.querySelectorAll('.dossier-empty-val').length).toBeGreaterThanOrEqual(4);

    component.copyCallbackError.set('Rückrufnummer konnte nicht kopiert werden.');
    fixture.detectChanges();
    expect(compiled.querySelector('.callback-copy-error[role="alert"]')?.textContent).toContain('Rückrufnummer');
  });

  it('should prevent stepper button mousedown from blurring input and keep stepper open on click (B6)', () => {
    fixture.componentRef.setInput('modalLayout', true);
    fixture.componentRef.setInput('readOnly', false);
    fixture.componentRef.setInput('emergencyData', { ...mockProtocol, injuredCount: '' });
    component.stepperOpen.set(true);
    fixture.detectChanges();

    const compiled = fixture.nativeElement as HTMLElement;
    const plusBtn = Array.from(compiled.querySelectorAll('.stepper-btn'))[1] as HTMLButtonElement;
    const mdEvent = new MouseEvent('mousedown', { cancelable: true, bubbles: true });
    plusBtn.dispatchEvent(mdEvent);
    expect(mdEvent.defaultPrevented).toBeTrue();
  });
});
