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

  it('should toggle alarmed units and count them', () => {
    expect(component.alarmedUnitsCount).toBe(1);

    component.toggleAlarm('NA');
    expect(component.emergencyData().alarmedNA).toBeTrue();
    expect(component.alarmedUnitsCount).toBe(2);

    component.toggleAlarm('NA');
    expect(component.emergencyData().alarmedNA).toBeFalse();
    expect(component.alarmedUnitsCount).toBe(1);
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

  it('should support 1-click type and 0/1/2/3+ injured controls with stepper (Issue 153)', () => {
    const compiled = fixture.nativeElement as HTMLElement;

    component.selectType('Brand');
    expect(component.emergencyData().type).toBe('Brand');
    expect(component.isTypeSelected('Brand')).toBeTrue();

    const presetButtons = Array.from(compiled.querySelectorAll('.preset-chip')) as HTMLButtonElement[];
    const preset2Btn = presetButtons.find((b) => b.textContent?.trim() === '2');
    expect(preset2Btn).toBeTruthy();
    preset2Btn!.click();
    fixture.detectChanges();

    expect(component.emergencyData().injuredCount).toBe(2);
    expect(component.isInjuredPresetActive(2)).toBeTrue();
    expect(compiled.querySelector('#injuredCount')).toBeNull();

    const moreBtn = compiled.querySelector('.preset-more') as HTMLButtonElement;
    expect(moreBtn).toBeTruthy();
    moreBtn.click();
    fixture.detectChanges();

    expect(component.emergencyData().injuredCount).toBe(3);
    expect(component.isInjuredMoreActive()).toBeTrue();
    expect(compiled.querySelector('#injuredCount')).toBeTruthy();

    component.stepInjuredCount(1);
    expect(component.emergencyData().injuredCount).toBe(4);
    component.stepInjuredCount(-1);
    expect(component.emergencyData().injuredCount).toBe(3);
  });

  it('should apply the same green active background to clicked alarm chips as selected type chips', () => {
    const compiled = fixture.nativeElement as HTMLElement;
    const selectedTypeChip = compiled.querySelector('.type-chip.selected') as HTMLElement;
    const naChip = compiled.querySelector('.alarm-chip.na') as HTMLButtonElement;
    const rdChip = compiled.querySelector('.alarm-chip.rd') as HTMLButtonElement;

    expect(selectedTypeChip).toBeTruthy();
    expect(naChip).toBeTruthy();
    expect(rdChip).toBeTruthy();
    expect(naChip.classList.contains('active')).toBeFalse();

    naChip.click();
    fixture.detectChanges();

    expect(naChip.classList.contains('active')).toBeTrue();
    expect(naChip.getAttribute('aria-pressed')).toBe('true');

    const typeBg = getComputedStyle(selectedTypeChip).backgroundColor;
    const naBg = getComputedStyle(naChip).backgroundColor;
    const rdBg = getComputedStyle(rdChip).backgroundColor;
    expect(naBg).toBe(typeBg);
    expect(rdBg).toBe(typeBg);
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

  it('should render Read-Only Dossier instead of form controls when readOnly is true (Critique #4)', () => {
    fixture.componentRef.setInput('modalLayout', true);
    fixture.componentRef.setInput('readOnly', true);
    fixture.detectChanges();

    const compiled = fixture.nativeElement as HTMLElement;
    expect(compiled.querySelector('.dossier-grid')).toBeTruthy();
    expect(compiled.querySelector('.protocol-form')).toBeNull();
  });
});
