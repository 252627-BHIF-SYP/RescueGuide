import { TestBed } from '@angular/core/testing';
import { provideZonelessChangeDetection } from '@angular/core';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { provideRouter } from '@angular/router';
import { EmergencyService } from './emergency.service';
import { environment } from '../../environments/environment';

describe('EmergencyService', () => {
  let service: EmergencyService;
  let httpMock: HttpTestingController;

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [
        provideZonelessChangeDetection(),
        provideHttpClient(),
        provideHttpClientTesting(),
        provideRouter([]),
      ],
    });
    service = TestBed.inject(EmergencyService);
    httpMock = TestBed.inject(HttpTestingController);
  });

  afterEach(() => {
    httpMock.verify();
    service.ngOnDestroy();
  });

  it('should transition saveState idle -> saving -> saved and error on failure (F6)', () => {
    expect(service.saveState()).toBe('idle');
    expect(service.lastSavedAt()).toBeNull();

    service.activeEmergencyId.set(12);
    service.activeProtocolId.set(34);

    let completed = false;
    service.saveActiveProtocol().subscribe({
      next: () => {
        completed = true;
      },
    });

    expect(service.saveState()).toBe('saving');
    const putReq = httpMock.expectOne(`${environment.apiUrl}/EmergencyProtocol/34`);
    expect(putReq.request.method).toBe('PUT');
    putReq.flush({});

    expect(completed).toBeTrue();
    expect(service.saveState()).toBe('saved');
    expect(service.lastSavedAt()).toBeTruthy();
    expect(service.saveError()).toBeNull();

    let errored = false;
    service.saveActiveProtocol().subscribe({
      error: () => {
        errored = true;
      },
    });
    expect(service.saveState()).toBe('saving');
    const failedReq = httpMock.expectOne(`${environment.apiUrl}/EmergencyProtocol/34`);
    failedReq.flush('Server Error', { status: 500, statusText: 'Internal Server Error' });

    expect(errored).toBeTrue();
    expect(service.saveState()).toBe('error');
    expect(service.saveError()).toBeTruthy();
  });

  it('should recover missing activeProtocolId via POST /Emergency and throw if recovery fails (F6)', () => {
    service.activeEmergencyId.set(null);
    service.activeProtocolId.set(null);
    service.protocol.update((p) => ({ ...p, address: 'Teststraße 1' }));

    let saved = false;
    service.saveActiveProtocol().subscribe({
      next: () => {
        saved = true;
      },
    });

    const postReq = httpMock.expectOne(`${environment.apiUrl}/Emergency`);
    expect(postReq.request.method).toBe('POST');
    expect(postReq.request.body.status).toBe(1);
    expect(postReq.request.body.endedAt).toBeTruthy();
    postReq.flush({ id: 55, protocol: { id: 88, emergencyId: 55 } });

    const putReq = httpMock.expectOne(`${environment.apiUrl}/EmergencyProtocol/88`);
    expect(putReq.request.method).toBe('PUT');
    expect(putReq.request.body.address).toBe('Teststraße 1');
    putReq.flush({});

    expect(saved).toBeTrue();
    expect(service.activeEmergencyId()).toBe(55);
    expect(service.activeProtocolId()).toBe(88);
    expect(service.saveState()).toBe('saved');

    // Now test failure when protocol ID is missing and recovery POST fails
    service.activeEmergencyId.set(null);
    service.activeProtocolId.set(null);

    let nextCalled = false;
    let errorCalled = false;
    service.saveActiveProtocol().subscribe({
      next: () => {
        nextCalled = true;
      },
      error: () => {
        errorCalled = true;
      },
    });

    const failedPost = httpMock.expectOne(`${environment.apiUrl}/Emergency`);
    failedPost.flush('Fail', { status: 503, statusText: 'Service Unavailable' });

    expect(nextCalled).toBeFalse();
    expect(errorCalled).toBeTrue();
    expect(service.saveState()).toBe('error');
  });

  it('should immediately close PUT /Emergency/{id}/close on endEmergency(true) idempotently while keeping session for review', () => {
    service.isActive.set(true);
    service.activeEmergencyId.set(77);
    service.activeProtocolId.set(99);

    service.endEmergency(true);

    expect(service.isActive()).toBeFalse();
    expect(service.activeEmergencyId()).toBe(77);
    const saveReq = httpMock.expectOne(`${environment.apiUrl}/EmergencyProtocol/99`);
    expect(saveReq.request.method).toBe('PUT');
    saveReq.flush({});

    const closeReq = httpMock.expectOne(`${environment.apiUrl}/Emergency/77/close`);
    expect(closeReq.request.method).toBe('PUT');
    closeReq.flush({});

    // Subsequent closeActiveEmergency() during finishReviewAndExit must be a no-op
    let closed = false;
    service.closeActiveEmergency().subscribe(() => {
      closed = true;
    });
    httpMock.expectNone(`${environment.apiUrl}/Emergency/77/close`);
    expect(closed).toBeTrue();
  });

  it('should retry closeActiveEmergency if initial close failed and await pending createEmergency', async () => {
    service.isActive.set(true);
    service.activeEmergencyId.set(81);
    service.activeProtocolId.set(91);

    service.endEmergency(true);
    httpMock.expectOne(`${environment.apiUrl}/EmergencyProtocol/91`).flush({});
    httpMock
      .expectOne(`${environment.apiUrl}/Emergency/81/close`)
      .flush('Server Error', { status: 500, statusText: 'Error' });

    let retried = false;
    service.closeActiveEmergency().subscribe(() => {
      retried = true;
    });
    const retryReq = httpMock.expectOne(`${environment.apiUrl}/Emergency/81/close`);
    retryReq.flush({});
    expect(retried).toBeTrue();

    service.clearActiveEmergency();

    // Test awaiting pendingCreationPromise when closing right after createEmergency
    const createPromise = service.createEmergency();
    const createReq = httpMock.expectOne(`${environment.apiUrl}/Emergency`);
    let closedPending = false;
    const closeSub = service.closeActiveEmergency().subscribe(() => {
      closedPending = true;
    });
    httpMock.expectNone(`${environment.apiUrl}/Emergency/92/close`);

    createReq.flush({ id: 92, protocol: { id: 192, emergencyId: 92 } });
    await createPromise;

    httpMock.match(`${environment.apiUrl}/EmergencyProtocol/192`).forEach((req) => req.flush({}));

    const delayedCloseReq = httpMock.expectOne(`${environment.apiUrl}/Emergency/92/close`);
    expect(delayedCloseReq.request.method).toBe('PUT');
    delayedCloseReq.flush({});
    expect(closedPending).toBeTrue();
    closeSub.unsubscribe();
  });
});
