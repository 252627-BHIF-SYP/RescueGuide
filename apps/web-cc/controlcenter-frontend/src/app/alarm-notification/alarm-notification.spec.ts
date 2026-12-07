import { TestBed, ComponentFixture } from '@angular/core/testing';
import { provideZonelessChangeDetection, signal, WritableSignal } from '@angular/core';
import { provideHttpClient } from '@angular/common/http';
import { provideHttpClientTesting } from '@angular/common/http/testing';
import { provideRouter, Router } from '@angular/router';
import { Subject } from 'rxjs';
import { AlarmNotificationComponent } from './alarm-notification';
import { AlarmData, AlarmService } from '../services/alarm.service';
import { AuthService } from '../services/auth.service';
import { SignalingService } from '../services/signaling.service';
import { EmergencyService } from '../services/emergency.service';

describe('AlarmNotificationComponent', () => {
  let component: AlarmNotificationComponent;
  let fixture: ComponentFixture<AlarmNotificationComponent>;
  let alarmStream$: Subject<AlarmData | null>;
  let clearAlarmSpy: jasmine.Spy;
  let isLoggedInSignal: WritableSignal<boolean>;
  let connectSpy: jasmine.Spy;
  let disconnectSpy: jasmine.Spy;
  let onSpy: jasmine.Spy;
  let offSpy: jasmine.Spy;
  let emitSpy: jasmine.Spy;
  let createEmergencySpy: jasmine.Spy;
  let setActiveCallerLocationSpy: jasmine.Spy;
  let isEmergencyActiveSignal: WritableSignal<boolean>;
  let audioPlaySpy: jasmine.Spy;
  let audioPauseSpy: jasmine.Spy;

  const flushMicrotasks = async () => {
    await Promise.resolve();
    await Promise.resolve();
    await Promise.resolve();
  };

  beforeEach(async () => {
    alarmStream$ = new Subject<AlarmData | null>();
    clearAlarmSpy = jasmine.createSpy('clearAlarm');
    isLoggedInSignal = signal(true);
    connectSpy = jasmine.createSpy('connect');
    disconnectSpy = jasmine.createSpy('disconnect');
    onSpy = jasmine.createSpy('on');
    offSpy = jasmine.createSpy('off');
    emitSpy = jasmine.createSpy('emit');
    createEmergencySpy = jasmine.createSpy('createEmergency').and.resolveTo();
    setActiveCallerLocationSpy = jasmine.createSpy('setActiveCallerLocation');
    isEmergencyActiveSignal = signal(false);

    await TestBed.configureTestingModule({
      imports: [AlarmNotificationComponent],
      providers: [
        provideZonelessChangeDetection(),
        provideHttpClient(),
        provideHttpClientTesting(),
        provideRouter([]),
        {
          provide: AuthService,
          useValue: {
            isLoggedIn: () => isLoggedInSignal(),
            isAuthenticated: isLoggedInSignal.asReadonly(),
            userName: signal('Disponent Test'),
          },
        },
        {
          provide: AlarmService,
          useValue: {
            alarmStream$: alarmStream$.asObservable(),
            clearAlarm: clearAlarmSpy,
          },
        },
        {
          provide: SignalingService,
          useValue: {
            connect: connectSpy,
            disconnect: disconnectSpy,
            on: onSpy,
            off: offSpy,
            emit: emitSpy,
          },
        },
        {
          provide: EmergencyService,
          useValue: {
            isActive: isEmergencyActiveSignal,
            createEmergency: createEmergencySpy,
            setActiveCallerLocation: setActiveCallerLocationSpy,
          },
        },
      ],
    }).compileComponents();

    fixture = TestBed.createComponent(AlarmNotificationComponent);
    component = fixture.componentInstance;
    const internalAudio = (component as any).audio as HTMLAudioElement;
    audioPlaySpy = spyOn(internalAudio, 'play').and.returnValue(Promise.resolve());
    audioPauseSpy = spyOn(internalAudio, 'pause').and.callThrough();
    fixture.detectChanges();
  });

  afterEach(() => {
    fixture.destroy();
  });

  it('should silence alarm on Escape without rejecting emergency and reject only via 2-step confirmation (F22)', () => {
    alarmStream$.next({
      id: 'caller-1',
      caller: 'Ersthelfer Max',
      location: 'Ringstraße 1, Wien',
      type: 'Medizinischer Notfall',
    });
    fixture.detectChanges();

    const rejectSpy = spyOn(component, 'onReject').and.callThrough();
    const escEv = new KeyboardEvent('keydown', { key: 'Escape', cancelable: true });
    component.handleKeyboardEvent(escEv);
    fixture.detectChanges();

    expect(escEv.defaultPrevented).toBeTrue();
    expect(rejectSpy).not.toHaveBeenCalled();
    expect(emitSpy).not.toHaveBeenCalledWith('call-rejected', jasmine.anything());
    expect(component.isClosing()).toBeFalse();
    expect(component.isMuted()).toBeTrue();

    const muteBtn = (fixture.nativeElement as HTMLElement).querySelector('.btn-mute-alarm') as HTMLButtonElement;
    expect(muteBtn).toBeTruthy();
    expect(muteBtn.textContent).toContain('Stumm');

    component.toggleMute();
    fixture.detectChanges();
    expect(component.isMuted()).toBeFalse();

    const rejectBtn = (fixture.nativeElement as HTMLElement).querySelector('.btn-reject') as HTMLButtonElement;
    rejectBtn.click();
    fixture.detectChanges();
    expect(component.confirmingReject()).toBeTrue();
    expect(emitSpy).not.toHaveBeenCalledWith('call-rejected', jasmine.anything());

    const backBtn = (fixture.nativeElement as HTMLElement).querySelector('.btn-reject-back') as HTMLButtonElement;
    backBtn.click();
    fixture.detectChanges();
    expect(component.confirmingReject()).toBeFalse();
    expect(emitSpy).not.toHaveBeenCalledWith('call-rejected', jasmine.anything());

    const rejectBtnAgain = (fixture.nativeElement as HTMLElement).querySelector('.btn-reject') as HTMLButtonElement;
    rejectBtnAgain.click();
    fixture.detectChanges();

    const confirmBtn = (fixture.nativeElement as HTMLElement).querySelector('.btn-reject-confirm') as HTMLButtonElement;
    expect(confirmBtn).toBeTruthy();
    confirmBtn.click();
    fixture.detectChanges();

    expect(emitSpy).toHaveBeenCalledWith('call-rejected', {
      to: 'caller-1',
      from: 'controlcenter',
      reason: 'declined',
    });
    expect(component.isClosing()).toBeTrue();
  });

  it('should keep "Einsatz annehmen" as 1-click even while reject confirmation is open (F22)', () => {
    alarmStream$.next({
      id: 'caller-accept',
      caller: 'Max',
      location: 'Opernring 2',
      type: 'Brand',
    });
    fixture.detectChanges();

    component.requestReject();
    fixture.detectChanges();
    expect(component.confirmingReject()).toBeTrue();

    const acceptBtn = (fixture.nativeElement as HTMLElement).querySelector('.btn-accept') as HTMLButtonElement;
    acceptBtn.click();
    fixture.detectChanges();

    expect(component.confirmingReject()).toBeFalse();
    expect(emitSpy).toHaveBeenCalledWith('call-accepted', {
      to: 'caller-accept',
      from: 'controlcenter',
    });
    expect(component.isClosing()).toBeTrue();
  });

  it('should show audio activation banner on NotAllowedError and clear it when user activates audio (F1)', async () => {
    const notAllowedErr = new DOMException('Autoplay blocked', 'NotAllowedError');
    audioPlaySpy.and.returnValue(Promise.reject(notAllowedErr));

    alarmStream$.next({
      id: 'caller-audio',
      caller: 'Laura',
      location: 'Stephansplatz 1',
      type: 'Medizinischer Notfall',
    });
    await flushMicrotasks();
    fixture.detectChanges();

    expect(component.audioBlocked()).toBeTrue();
    const enableBtn = (fixture.nativeElement as HTMLElement).querySelector('.btn-enable-audio') as HTMLButtonElement;
    expect(enableBtn).toBeTruthy();
    expect(enableBtn.textContent).toContain('Alarmton aktivieren');

    audioPlaySpy.and.returnValue(Promise.resolve());
    enableBtn.click();
    await flushMicrotasks();
    fixture.detectChanges();

    expect(component.audioBlocked()).toBeFalse();
    expect((fixture.nativeElement as HTMLElement).querySelector('.btn-enable-audio')).toBeNull();
  });

  it('should gate signaling connection, incoming alarms, and onAccept by auth state (F2)', () => {
    expect(connectSpy).toHaveBeenCalledTimes(1);

    isLoggedInSignal.set(false);
    TestBed.flushEffects();
    fixture.detectChanges();

    expect(disconnectSpy).toHaveBeenCalled();
    expect(offSpy).toHaveBeenCalledTimes(3);

    alarmStream$.next({
      id: 'caller-logged-out',
      caller: 'Anonym',
      location: 'Unbekannt',
      type: 'Notfall (App)',
    });
    fixture.detectChanges();

    expect(component.activeAlarm()).toBeNull();
    component.onAccept();
    expect(createEmergencySpy).not.toHaveBeenCalled();
    expect(emitSpy).not.toHaveBeenCalled();
  });

  it('should not cancel closeTimer on GPS location-update and should keep muted alarm muted on updates (F3)', () => {
    jasmine.clock().install();
    try {
      const router = TestBed.inject(Router);
      const navigateSpy = spyOn(router, 'navigate').and.resolveTo(true);

      alarmStream$.next({
        id: 'caller-gps',
        caller: 'Jonas',
        location: 'Standort wird ermittelt...',
        type: 'Verkehrsunfall',
      });
      fixture.detectChanges();

      component.handleKeyboardEvent(new KeyboardEvent('keydown', { key: 'Escape', cancelable: true }));
      fixture.detectChanges();
      expect(component.isMuted()).toBeTrue();

      const playCallsBeforeUpdate = audioPlaySpy.calls.count();
      alarmStream$.next({
        id: 'caller-gps',
        caller: 'Jonas',
        location: 'Mariahilfer Straße 10',
        type: 'Verkehrsunfall',
        lat: 48.198,
        lng: 16.351,
      });
      fixture.detectChanges();

      expect(component.isMuted()).toBeTrue();
      expect(audioPlaySpy.calls.count()).toBe(playCallsBeforeUpdate);

      component.onAccept();
      expect(component.isClosing()).toBeTrue();

      alarmStream$.next({
        id: 'caller-gps',
        caller: 'Jonas',
        location: 'Mariahilfer Straße 12',
        type: 'Verkehrsunfall',
        lat: 48.199,
        lng: 16.352,
      });
      fixture.detectChanges();
      expect(component.isClosing()).toBeTrue();

      jasmine.clock().tick(150);
      expect(clearAlarmSpy).toHaveBeenCalled();
      expect(navigateSpy).toHaveBeenCalledWith(['/emergency-page']);
    } finally {
      jasmine.clock().uninstall();
    }
  });

  it('should unregister bound signaling handlers on destroy without wiping AlarmService listeners and format local date/type (F56)', () => {
    jasmine.clock().install();
    try {
      jasmine.clock().mockDate(new Date(2026, 11, 8, 0, 30, 0));

      alarmStream$.next({
        id: 'caller-map',
        caller: 'Elena',
        location: 'Karlsplatz 1',
        type: 'Notfall (App)',
      });
      fixture.detectChanges();

      component.onAccept();

      expect(createEmergencySpy).toHaveBeenCalledWith(
        jasmine.objectContaining({
          date: '2026-12-08',
          time: '00:30',
          address: 'Karlsplatz 1',
          type: '',
        }),
      );
      jasmine.clock().tick(150);

      alarmStream$.next({
        id: 'caller-explicit-type',
        caller: 'Lukas',
        location: 'Stephansplatz 2',
        type: 'Brand',
      });
      fixture.detectChanges();

      component.onAccept();
      expect(createEmergencySpy).toHaveBeenCalledWith(
        jasmine.objectContaining({
          address: 'Stephansplatz 2',
          type: 'Brand',
        }),
      );
      jasmine.clock().tick(150);
    } finally {
      jasmine.clock().uninstall();
    }

    const registeredHandlers = new Map<string, (...args: any[]) => void>();
    for (const call of onSpy.calls.allArgs()) {
      registeredHandlers.set(call[0], call[1]);
    }

    fixture.destroy();

    expect(offSpy).toHaveBeenCalledWith('call-request', registeredHandlers.get('call-request'));
    expect(offSpy).toHaveBeenCalledWith('call-offer', registeredHandlers.get('call-offer'));
    expect(offSpy).toHaveBeenCalledWith('ice-candidate', registeredHandlers.get('ice-candidate'));
    expect(offSpy).not.toHaveBeenCalledWith('incoming-call');
    for (const call of offSpy.calls.allArgs()) {
      expect(typeof call[1]).toBe('function');
    }
    expect(audioPauseSpy).toHaveBeenCalled();
  });

  it('should place role="alertdialog" on .alarm-card (F10)', () => {
    alarmStream$.next({
      id: 'caller-2',
      caller: 'Anna',
      location: 'Hauptplatz 3',
      type: 'Brand',
    });
    fixture.detectChanges();

    const compiled = fixture.nativeElement as HTMLElement;
    const overlay = compiled.querySelector('.alarm-overlay') as HTMLElement;
    const card = compiled.querySelector('.alarm-card') as HTMLElement;
    expect(overlay.getAttribute('role')).toBeNull();
    expect(card.getAttribute('role')).toBe('alertdialog');
  });
});
