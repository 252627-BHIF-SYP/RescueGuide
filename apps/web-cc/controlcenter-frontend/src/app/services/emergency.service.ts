import { Injectable, signal, inject, OnDestroy } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { AuthService } from './auth.service';
import { environment } from '../../environments/environment';
import { Observable, Subject, Subscription, defer, firstValueFrom, from, of, throwError } from 'rxjs';
import { debounceTime, map, switchMap, tap } from 'rxjs/operators';

export type ProtocolSaveState = 'idle' | 'saving' | 'saved' | 'error';

export interface Notruf {
  userId: string;
  latitude: number;
  longitude: number;
}

export interface EmergencyProtocol {
  id?: number;
  emergencyId?: number;
  type: string;
  callerName: string;
  callerType: string;
  callbackNumber: string;
  address: string;
  injuredCount: string | number;
  description: string;
  dispatcherName: string;
  date: string;
  time: string;
  alarmedRD: boolean;
  alarmedNA: boolean;
  alarmedPol: boolean;
  alarmedFW: boolean;
  /** JSON-serialisierter Maßnahmenverlauf (InstructionHistoryEntry[]) */
  instructionHistory?: string | null;
}

@Injectable({
  providedIn: 'root',
})
export class EmergencyService implements OnDestroy {
  private http = inject(HttpClient);
  private auth = inject(AuthService);

  // State Signals
  isActive = signal<boolean>(false);
  protocol = signal<EmergencyProtocol>(this.getDefaultProtocol());
  durationSeconds = signal<number>(0);
  activeEmergencyId = signal<number | null>(null);
  activeProtocolId = signal<number | null>(null);
  activeCallerId = signal<string | null>(null);
  currentLocation = signal<Notruf | null>(null);
  saveState = signal<ProtocolSaveState>('idle');
  lastSavedAt = signal<Date | null>(null);
  saveError = signal<string | null>(null);

  private timerInterval: any;
  private saveSubject = new Subject<void>();
  private saveSubjectSub?: Subscription;
  private saveSub?: Subscription;
  private pendingCreationPromise: Promise<number | null> | null = null;
  private closedEmergencyId: number | null = null;
  private confirmedOtherProtocolKeys = new Set<string>();

  constructor() {
    this.saveSubjectSub = this.saveSubject.pipe(debounceTime(1000)).subscribe(() => {
      this.executeSaveProtocol();
    });
  }

  ngOnDestroy() {
    this.stopTimer();
    this.saveSubjectSub?.unsubscribe();
    this.saveSub?.unsubscribe();
  }

  markOtherTypeConfirmed(key: string): void {
    this.confirmedOtherProtocolKeys.add(key);
  }

  isOtherTypeConfirmed(key: string): boolean {
    return this.confirmedOtherProtocolKeys.has(key);
  }

  private formatLocalDate(date: Date): string {
    const year = date.getFullYear();
    const month = String(date.getMonth() + 1).padStart(2, '0');
    const day = String(date.getDate()).padStart(2, '0');
    return `${year}-${month}-${day}`;
  }

  private formatLocalTime(date: Date): string {
    const hours = String(date.getHours()).padStart(2, '0');
    const minutes = String(date.getMinutes()).padStart(2, '0');
    return `${hours}:${minutes}`;
  }

  private getDefaultProtocol(): EmergencyProtocol {
    const now = new Date();
    return {
      type: '',
      callerName: '',
      callerType: '',
      callbackNumber: '',
      address: '',
      injuredCount: '',
      description: '',
      dispatcherName: '',
      date: this.formatLocalDate(now),
      time: this.formatLocalTime(now),
      alarmedRD: false,
      alarmedNA: false,
      alarmedPol: false,
      alarmedFW: false,
    };
  }

  updateProtocol(data: Partial<EmergencyProtocol>) {
    this.protocol.update((p) => ({ ...p, ...data }));
    this.saveProtocol();
  }

  setActiveCallerLocation(callerId: string, latitude?: number, longitude?: number) {
    this.activeCallerId.set(callerId);
    this.currentLocation.set(
      Number.isFinite(latitude) && Number.isFinite(longitude)
        ? { userId: callerId, latitude: latitude!, longitude: longitude! }
        : null,
    );
  }

  updateActiveCallerLocation(callerId: string, latitude: number, longitude: number) {
    if (this.activeCallerId() !== callerId) return;
    this.currentLocation.set({ userId: callerId, latitude, longitude });
  }

  async createEmergency(initialData?: Partial<EmergencyProtocol>) {
    const protocolInitialData = {
      ...initialData,
      dispatcherName: initialData?.dispatcherName?.trim() || this.auth.userName()?.trim() || '',
    };
    this.protocol.set({ ...this.getDefaultProtocol(), ...protocolInitialData });
    this.saveState.set('saving');
    this.saveError.set(null);
    this.lastSavedAt.set(null);
    this.closedEmergencyId = null;

    const emergencyPayload = {
      startedAt: new Date().toISOString(),
      status: 0, // 0 = Active
    };

    const creationRun = (async (): Promise<number | null> => {
      try {
        const res = await firstValueFrom(
          this.http.post<any>(`${environment.apiUrl}/Emergency`, emergencyPayload),
        );
        this.activeEmergencyId.set(res.id ?? null);
        const createdProtocolId: number | null = res.protocol?.id ?? null;
        if (createdProtocolId) {
          this.activeProtocolId.set(createdProtocolId);
        }
        this.protocol.update((current) => ({
          ...this.getDefaultProtocol(),
          ...(res.protocol ?? {}),
          ...current,
          id: createdProtocolId ?? current.id,
          emergencyId: res.id ?? current.emergencyId,
        }));
        console.log('Emergency created with ID:', res.id);
        return createdProtocolId;
      } catch (err) {
        console.error('Error creating emergency', err);
        this.saveState.set('error');
        this.saveError.set('Einsatz konnte nicht angelegt werden. Erneuter Versuch beim Speichern.');
        return null;
      }
    })();

    this.pendingCreationPromise = creationRun;
    try {
      const createdProtocolId = await creationRun;
      if (createdProtocolId) {
        this.executeSaveProtocol();
      }
    } finally {
      if (this.pendingCreationPromise === creationRun) {
        this.pendingCreationPromise = null;
      }
    }
  }

  saveProtocol() {
    this.saveSubject.next();
  }

  private createRecoveryProtocol$(): Observable<number> {
    const isActive = this.isActive();
    const nowIso = new Date().toISOString();
    const emergencyPayload = {
      startedAt: nowIso,
      endedAt: isActive ? null : nowIso,
      status: isActive ? 0 : 1,
    };

    return this.http.post<any>(`${environment.apiUrl}/Emergency`, emergencyPayload).pipe(
      map((res) => {
        const protocolId: number | null = res?.protocol?.id ?? null;
        if (!protocolId) {
          throw new Error('Protokoll konnte nicht angelegt werden (keine Protokoll-ID).');
        }
        if (res?.id) {
          this.activeEmergencyId.set(res.id);
          if (!isActive) {
            this.closedEmergencyId = res.id;
          }
        }
        this.activeProtocolId.set(protocolId);
        this.protocol.update((current) => ({
          ...current,
          id: protocolId,
          emergencyId: res?.id ?? current.emergencyId,
        }));
        return protocolId;
      }),
    );
  }

  private ensureProtocolId$(): Observable<number> {
    const protocolId = this.activeProtocolId();
    if (protocolId) {
      return of(protocolId);
    }

    if (this.pendingCreationPromise) {
      return from(this.pendingCreationPromise).pipe(
        switchMap((createdId) => {
          const resolvedId = createdId ?? this.activeProtocolId();
          if (resolvedId) {
            return of(resolvedId);
          }
          return this.createRecoveryProtocol$();
        }),
      );
    }

    return this.createRecoveryProtocol$();
  }

  saveActiveProtocol(): Observable<unknown> {
    return defer(() => {
      this.saveState.set('saving');
      this.saveError.set(null);
      return this.ensureProtocolId$();
    }).pipe(
      switchMap((protocolId) => {
        const payload = {
          ...this.protocol(),
          id: protocolId,
          emergencyId: this.activeEmergencyId() ?? this.protocol().emergencyId,
        };
        return this.http.put(`${environment.apiUrl}/EmergencyProtocol/${protocolId}`, payload);
      }),
      tap({
        next: () => {
          this.saveState.set('saved');
          this.lastSavedAt.set(new Date());
          this.saveError.set(null);
        },
        error: () => {
          this.saveState.set('error');
          this.saveError.set('Protokoll konnte nicht gespeichert werden.');
        },
      }),
    );
  }

  executeSaveProtocol() {
    this.saveSub?.unsubscribe();
    this.saveSub = this.saveActiveProtocol().subscribe({
      next: () => console.log('Protocol saved successfully'),
      error: (err) => console.error('Error saving protocol', err),
    });
  }

  retrySaveProtocol(): void {
    this.executeSaveProtocol();
  }

  getProtocolByEmergencyId(emergencyId: number) {
    return this.http.get<EmergencyProtocol>(
      `${environment.apiUrl}/EmergencyProtocol/ByEmergency/${emergencyId}`,
    );
  }

  saveProtocolById(protocolId: number, data: Partial<EmergencyProtocol>) {
    return this.http.put(`${environment.apiUrl}/EmergencyProtocol/${protocolId}`, data);
  }

  closeActiveEmergency(): Observable<unknown> {
    return defer(() => {
      const immediateId = this.activeEmergencyId();
      if (immediateId) {
        return of(immediateId);
      }
      if (this.pendingCreationPromise) {
        return from(this.pendingCreationPromise).pipe(map(() => this.activeEmergencyId()));
      }
      return of(null);
    }).pipe(
      switchMap((emergencyId) => {
        if (!emergencyId || this.closedEmergencyId === emergencyId) {
          return of(null);
        }
        return this.http
          .put(`${environment.apiUrl}/Emergency/${emergencyId}/close`, {})
          .pipe(tap(() => { this.closedEmergencyId = emergencyId; }));
      }),
    );
  }

  endEmergency(keepSessionForReview = false) {
    this.isActive.set(false);
    this.activeCallerId.set(null);
    this.currentLocation.set(null);
    this.stopTimer();
    this.executeSaveProtocol();

    this.closeActiveEmergency().subscribe({
      next: () => console.log('Emergency ended in backend'),
      error: (err) => console.error('Error ending emergency', err),
    });

    if (!keepSessionForReview) {
      this.clearActiveEmergency();
    }
  }

  clearActiveEmergency() {
    this.saveSub?.unsubscribe();
    this.saveSub = undefined;
    this.pendingCreationPromise = null;
    this.closedEmergencyId = null;
    this.activeEmergencyId.set(null);
    this.activeProtocolId.set(null);
    this.activeCallerId.set(null);
    this.currentLocation.set(null);
    this.protocol.set(this.getDefaultProtocol());
    this.saveState.set('idle');
    this.lastSavedAt.set(null);
    this.saveError.set(null);
    this.confirmedOtherProtocolKeys.clear();
    this.stopTimer();
    this.resetTimer();
  }

  startTimer() {
    if (this.timerInterval) return;
    this.timerInterval = setInterval(() => {
      this.durationSeconds.update((s) => s + 1);
    }, 1000);
  }

  stopTimer() {
    if (this.timerInterval) {
      clearInterval(this.timerInterval);
      this.timerInterval = undefined;
    }
  }

  resetTimer() {
    this.durationSeconds.set(0);
  }
}
