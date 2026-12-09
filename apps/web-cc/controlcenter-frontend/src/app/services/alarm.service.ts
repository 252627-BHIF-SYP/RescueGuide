import { Injectable, inject } from '@angular/core';
import { BehaviorSubject } from 'rxjs';
import { SignalingService } from './signaling.service';
import { EmergencyService } from './emergency.service';

export interface AlarmData {
  id: string;
  type: string;
  location: string;
  latitude?: number;
  longitude?: number;
  caller: string;
  lat?: number;
  lng?: number;
}

const VALID_ALARM_TYPES = new Set([
  'Medizinischer Notfall',
  'Verkehrsunfall',
  'Brand',
  'Polizeilicher Notfall',
  'Technische Hilfeleistung',
  'Sonstiges',
]);

@Injectable({
  providedIn: 'root',
})
export class AlarmService {
  private signaling = inject(SignalingService);
  private emergencyService = inject(EmergencyService);

  // Alarme entstehen ausschließlich durch eingehende Notrufe der Mobile App
  private alarmSubject = new BehaviorSubject<AlarmData | null>(null);
  public alarmStream$ = this.alarmSubject.asObservable();

  constructor() {
    this.initListeners();
  }

  private normalizeAlarmType(rawType: unknown): string {
    if (typeof rawType !== 'string') {
      return 'Unbekannt';
    }
    const trimmed = rawType.trim();
    if (!trimmed) {
      return 'Unbekannt';
    }
    if (VALID_ALARM_TYPES.has(trimmed)) {
      return trimmed;
    }
    if (trimmed.toLowerCase() === 'emergency' || trimmed === 'Notfall (App)') {
      return 'Notfall (App)';
    }
    return 'Unbekannt';
  }

  private resolveCallerDisplayName(metadata: any, rawFrom: unknown): string {
    const explicitName = typeof metadata?.callerName === 'string' ? metadata.callerName.trim() : '';
    if (explicitName) {
      return explicitName;
    }

    const fromStr = typeof rawFrom === 'string' ? rawFrom.trim() : '';
    if (
      !fromStr ||
      /^(mobile-sim-\d+|socket[-_]|caller[-_]|[0-9a-f]{8}-[0-9a-f-]{27}|[A-Za-z0-9_-]{16,})$/i.test(
        fromStr,
      )
    ) {
      return 'Ersthelfer (App)';
    }

    return fromStr;
  }

  private initListeners() {
    const handleIncomingCall = (data: any) => {
      const metadata = data.metadata || {};
      const loc = metadata.location || {};

      this.alarmSubject.next({
        id: data.from,
        type: this.normalizeAlarmType(metadata.type),
        location: loc.address || 'Standort wird ermittelt...',
        caller: this.resolveCallerDisplayName(metadata, data.from),
        lat: loc.latitude,
        lng: loc.longitude,
      });
    };
    this.signaling.on('call-request', handleIncomingCall);
    this.signaling.on('incoming-call', handleIncomingCall);

    this.signaling.on('location-update', (data: any) => {
      const currentAlarm = this.alarmSubject.value;
      const latitude = data.location?.latitude;
      const longitude = data.location?.longitude;
      if (typeof latitude === 'number' && typeof longitude === 'number') {
        this.emergencyService.updateActiveCallerLocation(data.from, latitude, longitude);
      }
      // Das Popup nur updaten, wenn das Update zum aktuellen Anrufer gehört
      if (currentAlarm && currentAlarm.id === data.from && data.location) {
        this.alarmSubject.next({
          ...currentAlarm,
          location: data.location.address || currentAlarm.location,
          lat: data.location.latitude,
          lng: data.location.longitude,
        });
      }
    });

    // 3. (Optional) Wenn der Anrufer in der App auflegt, bevor man rangeht, Popup schließen
    this.signaling.on('call-end', () => {
      this.clearAlarm();
    });
  }

  clearAlarm() {
    this.alarmSubject.next(null);
  }
}
