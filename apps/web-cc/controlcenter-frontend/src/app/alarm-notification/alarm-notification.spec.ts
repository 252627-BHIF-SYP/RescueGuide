import { TestBed, ComponentFixture } from '@angular/core/testing';
import { provideZonelessChangeDetection } from '@angular/core';
import { provideHttpClient } from '@angular/common/http';
import { provideHttpClientTesting } from '@angular/common/http/testing';
import { provideRouter } from '@angular/router';
import { Subject } from 'rxjs';
import { AlarmNotificationComponent } from './alarm-notification';
import { AlarmData, AlarmService } from '../services/alarm.service';
import { SignalingService } from '../services/signaling.service';

describe('AlarmNotificationComponent', () => {
  let component: AlarmNotificationComponent;
  let fixture: ComponentFixture<AlarmNotificationComponent>;
  let alarmStream$: Subject<AlarmData | null>;
  let emitSpy: jasmine.Spy;

  beforeEach(async () => {
    alarmStream$ = new Subject<AlarmData | null>();
    emitSpy = jasmine.createSpy('emit');

    await TestBed.configureTestingModule({
      imports: [AlarmNotificationComponent],
      providers: [
        provideZonelessChangeDetection(),
        provideHttpClient(),
        provideHttpClientTesting(),
        provideRouter([]),
        {
          provide: AlarmService,
          useValue: {
            alarmStream$: alarmStream$.asObservable(),
            clearAlarm: jasmine.createSpy('clearAlarm'),
          },
        },
        {
          provide: SignalingService,
          useValue: {
            connect: () => {},
            on: () => {},
            off: () => {},
            emit: emitSpy,
          },
        },
      ],
    }).compileComponents();

    fixture = TestBed.createComponent(AlarmNotificationComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();
  });

  afterEach(() => {
    fixture.destroy();
  });

  it('should silence alarm on Escape without rejecting emergency and reject only via explicit action (F2)', () => {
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

    component.onReject();
    expect(emitSpy).toHaveBeenCalledWith('call-rejected', {
      to: 'caller-1',
      from: 'controlcenter',
      reason: 'declined',
    });
    expect(component.isClosing()).toBeTrue();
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
