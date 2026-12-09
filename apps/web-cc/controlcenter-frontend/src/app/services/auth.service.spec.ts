import { TestBed } from '@angular/core/testing';
import { provideZonelessChangeDetection } from '@angular/core';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { provideRouter, Router } from '@angular/router';
import { AuthService } from './auth.service';
import { SignalingService } from './signaling.service';
import { AlarmService } from './alarm.service';
import { CallContextService } from './call-context.service';
import { environment } from '../../environments/environment';

describe('AuthService', () => {
  let service: AuthService;
  let httpMock: HttpTestingController;
  let signalingDisconnectSpy: jasmine.Spy;
  let clearAlarmSpy: jasmine.Spy;
  let clearPendingOfferSpy: jasmine.Spy;
  let clearEarlyCandidatesSpy: jasmine.Spy;
  let navigateSpy: jasmine.Spy;

  beforeEach(() => {
    localStorage.clear();
    signalingDisconnectSpy = jasmine.createSpy('disconnect');
    clearAlarmSpy = jasmine.createSpy('clearAlarm');
    clearPendingOfferSpy = jasmine.createSpy('clearPendingOffer');
    clearEarlyCandidatesSpy = jasmine.createSpy('clearEarlyCandidates');

    TestBed.configureTestingModule({
      providers: [
        provideZonelessChangeDetection(),
        provideHttpClient(),
        provideHttpClientTesting(),
        provideRouter([]),
        {
          provide: SignalingService,
          useValue: {
            disconnect: signalingDisconnectSpy,
            on: () => {},
            off: () => {},
          },
        },
        {
          provide: AlarmService,
          useValue: {
            clearAlarm: clearAlarmSpy,
          },
        },
        {
          provide: CallContextService,
          useValue: {
            clearPendingOffer: clearPendingOfferSpy,
            clearEarlyCandidates: clearEarlyCandidatesSpy,
          },
        },
      ],
    });

    service = TestBed.inject(AuthService);
    httpMock = TestBed.inject(HttpTestingController);
    const router = TestBed.inject(Router);
    navigateSpy = spyOn(router, 'navigate').and.resolveTo(true);
  });

  afterEach(() => {
    httpMock.verify();
    localStorage.clear();
  });

  it('should update reactive auth state on login and clear signaling/alarm state on logout (F2)', () => {
    expect(service.isLoggedIn()).toBeFalse();
    expect(service.isAuthenticated()).toBeFalse();

    const payload = btoa(JSON.stringify({ unique_name: 'lena' }));
    const fakeJwt = `header.${payload}.sig`;

    service.login('lena', 'secret').subscribe();
    const req = httpMock.expectOne(`${environment.apiUrl}/auth/login`);
    req.flush({ token: fakeJwt });

    expect(service.isLoggedIn()).toBeTrue();
    expect(service.isAuthenticated()).toBeTrue();
    expect(service.userName()).toBe('lena');

    service.logout();

    expect(service.isLoggedIn()).toBeFalse();
    expect(service.isAuthenticated()).toBeFalse();
    expect(service.userName()).toBeNull();
    expect(localStorage.getItem('token')).toBeNull();
    expect(signalingDisconnectSpy).toHaveBeenCalledTimes(1);
    expect(clearAlarmSpy).toHaveBeenCalledTimes(1);
    expect(clearPendingOfferSpy).toHaveBeenCalledTimes(1);
    expect(clearEarlyCandidatesSpy).toHaveBeenCalledTimes(1);
    expect(navigateSpy).toHaveBeenCalledWith(['/login']);
  });
});
