import {
  Component,
  OnInit,
  OnDestroy,
  inject,
  signal,
  ChangeDetectorRef,
  ViewChild,
  ElementRef,
  HostListener,
  effect,
  untracked,
} from '@angular/core';
import { Router } from '@angular/router';
import { MatIcon } from '@angular/material/icon';
import { CdkTrapFocus } from '@angular/cdk/a11y';
import { AlarmService, AlarmData } from '../services/alarm.service';
import { AuthService } from '../services/auth.service';
import { SignalingService } from '../services/signaling.service';
import { CallContextService } from '../services/call-context.service';
import { EmergencyService } from '../services/emergency.service';
import { InstructionFlowService } from '../services/instruction-flow.service';
import { environment } from '../../environments/environment';
import { Subscription } from 'rxjs';

const ALARM_EXIT_DURATION_MS = 140;
const PROTOCOL_ALARM_TYPES = new Set([
  'Medizinischer Notfall',
  'Verkehrsunfall',
  'Brand',
  'Polizeilicher Notfall',
  'Technische Hilfeleistung',
  'Sonstiges',
]);

@Component({
  selector: 'app-alarm-notification',
  standalone: true,
  imports: [MatIcon, CdkTrapFocus],
  templateUrl: './alarm-notification.html',
  styleUrls: ['./alarm-notification.scss'],
})
export class AlarmNotificationComponent implements OnInit, OnDestroy {
  @ViewChild('acceptBtn') acceptBtn?: ElementRef<HTMLButtonElement>;

  private alarmService = inject(AlarmService);
  private authService = inject(AuthService);
  private router = inject(Router);
  private signaling = inject(SignalingService);
  private callContext = inject(CallContextService);
  private emergencyService = inject(EmergencyService);
  private instructionFlow = inject(InstructionFlowService);
  private cdr = inject(ChangeDetectorRef);

  activeAlarm = signal<AlarmData | null>(null);
  isClosing = signal<boolean>(false);
  elapsedSeconds = signal<number>(0);
  isMuted = signal<boolean>(false);
  audioBlocked = signal<boolean>(false);
  confirmingReject = signal<boolean>(false);

  private audio = new Audio('assets/sounds/alarm_tone.mp3');
  private audioCtx: AudioContext | null = null;
  private fallbackInterval?: ReturnType<typeof setInterval>;
  private fallbackPulseTimer?: ReturnType<typeof setTimeout>;
  private fallbackActive = false;

  private alarmSub?: Subscription;
  private closeTimer?: ReturnType<typeof setTimeout>;
  private focusTimer?: ReturnType<typeof setTimeout>;
  private elapsedTimer?: ReturnType<typeof setInterval>;
  private previousFocusedEl: HTMLElement | null = null;
  private listenersRegistered = false;

  private readonly handleCallRequest = (payload: any) => {
    if (!this.authService.isLoggedIn() || !payload) return;
    this.callContext.setPendingOffer(payload, payload.from);
  };

  private readonly handleCallOffer = (payload: any) => {
    if (!this.authService.isLoggedIn()) return;
    if (payload && payload.sdp) {
      this.callContext.setPendingOffer(payload.sdp, payload.from);
    }
  };

  private readonly handleIceCandidate = (payload: any) => {
    if (!this.authService.isLoggedIn()) return;
    if (payload && payload.candidate) {
      this.callContext.addEarlyCandidate(payload.candidate);
    }
  };

  constructor() {
    effect(() => {
      const loggedIn = this.authService.isLoggedIn();
      untracked(() => {
        if (loggedIn) {
          this.signaling.connect(environment.signalingUrl, 'controlcenter');
          this.registerSignalingListeners();
        } else {
          this.resetAlarmState();
          this.unregisterSignalingListeners();
          this.signaling.disconnect();
        }
      });
    });
  }

  ngOnInit() {
    this.alarmSub = this.alarmService.alarmStream$.subscribe((data) => {
      if (!this.authService.isLoggedIn()) {
        if (this.activeAlarm() !== null) {
          this.resetAlarmState();
          this.cdr.detectChanges();
        }
        return;
      }

      if (data) {
        if (this.isClosing()) {
          return;
        }

        const prevAlarm = this.activeAlarm();
        const isNewAlarm = !prevAlarm || prevAlarm.id !== data.id;
        this.activeAlarm.set(data);

        if (isNewAlarm) {
          this.isMuted.set(false);
          this.audioBlocked.set(false);
          this.confirmingReject.set(false);
          if (!prevAlarm) {
            this.previousFocusedEl =
              document.activeElement instanceof HTMLElement ? document.activeElement : null;
          }
          this.startElapsedTimer();
          this.playAlarm();
          this.cdr.detectChanges();
          if (this.focusTimer) clearTimeout(this.focusTimer);
          this.focusTimer = setTimeout(() => {
            this.acceptBtn?.nativeElement?.focus();
            this.focusTimer = undefined;
          }, 0);
        } else {
          if (!this.isMuted() && !this.isAlarmSoundPlaying() && !this.audioBlocked()) {
            this.playAlarm();
          }
          this.cdr.detectChanges();
        }
      } else {
        this.stopElapsedTimer();
        this.stopAlarmSound();
        this.isMuted.set(false);
        this.audioBlocked.set(false);
        this.confirmingReject.set(false);
        if (this.focusTimer) {
          clearTimeout(this.focusTimer);
          this.focusTimer = undefined;
        }
        if (!this.closeTimer) {
          this.isClosing.set(false);
        }
        this.activeAlarm.set(null);
        this.cdr.detectChanges();
      }
    });
  }

  private registerSignalingListeners(): void {
    if (this.listenersRegistered) return;
    this.signaling.on('call-request', this.handleCallRequest);
    this.signaling.on('call-offer', this.handleCallOffer);
    this.signaling.on('ice-candidate', this.handleIceCandidate);
    this.listenersRegistered = true;
  }

  private unregisterSignalingListeners(): void {
    if (!this.listenersRegistered) return;
    this.signaling.off('call-request', this.handleCallRequest);
    this.signaling.off('call-offer', this.handleCallOffer);
    this.signaling.off('ice-candidate', this.handleIceCandidate);
    this.listenersRegistered = false;
  }

  private resetAlarmState(): void {
    this.stopElapsedTimer();
    this.stopAlarmSound();
    if (this.closeTimer) {
      clearTimeout(this.closeTimer);
      this.closeTimer = undefined;
    }
    if (this.focusTimer) {
      clearTimeout(this.focusTimer);
      this.focusTimer = undefined;
    }
    this.previousFocusedEl = null;
    this.activeAlarm.set(null);
    this.isClosing.set(false);
    this.isMuted.set(false);
    this.audioBlocked.set(false);
    this.confirmingReject.set(false);
    this.elapsedSeconds.set(0);
  }

  private startElapsedTimer(): void {
    this.stopElapsedTimer();
    this.elapsedSeconds.set(0);
    this.elapsedTimer = setInterval(() => {
      this.elapsedSeconds.update((s) => s + 1);
    }, 1000);
  }

  private stopElapsedTimer(): void {
    if (this.elapsedTimer) {
      clearInterval(this.elapsedTimer);
      this.elapsedTimer = undefined;
    }
  }

  formatElapsed(seconds: number): string {
    const mins = Math.floor(seconds / 60);
    const secs = seconds % 60;
    return `${mins}:${secs.toString().padStart(2, '0')}`;
  }

  private isAlarmSoundPlaying(): boolean {
    return !this.audio.paused || this.fallbackActive;
  }

  private stopFallbackTone(): void {
    this.fallbackActive = false;
    if (this.fallbackInterval) {
      clearInterval(this.fallbackInterval);
      this.fallbackInterval = undefined;
    }
    if (this.fallbackPulseTimer) {
      clearTimeout(this.fallbackPulseTimer);
      this.fallbackPulseTimer = undefined;
    }
  }

  private stopAlarmSound(): void {
    this.audio.pause();
    this.stopFallbackTone();
  }

  private playTwoTonePulse(ctx: AudioContext): void {
    if (this.isMuted() || ctx.state !== 'running') return;
    const now = ctx.currentTime;
    const playStep = (freq: number, offset: number, duration: number) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq, now + offset);
      gain.gain.setValueAtTime(0.0001, now + offset);
      gain.gain.exponentialRampToValueAtTime(0.15, now + offset + 0.015);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + offset + duration);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now + offset);
      osc.stop(now + offset + duration + 0.01);
    };
    playStep(660, 0, 0.43);
    playStep(880, 0.45, 0.43);
  }

  private async startFallbackTone(): Promise<boolean> {
    if (this.isMuted()) return false;
    const AudioCtx =
      window.AudioContext ||
      (window as Window & { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return false;

    try {
      if (!this.audioCtx || this.audioCtx.state === 'closed') {
        this.audioCtx = new AudioCtx();
      }
      if (this.audioCtx.state === 'suspended') {
        await this.audioCtx.resume();
      }
      if (this.audioCtx.state !== 'running' || this.isMuted()) {
        return false;
      }

      this.stopFallbackTone();
      this.fallbackActive = true;
      this.playTwoTonePulse(this.audioCtx);
      this.fallbackInterval = setInterval(() => {
        if (!this.fallbackActive || this.isMuted() || !this.audioCtx) {
          this.stopFallbackTone();
          return;
        }
        this.playTwoTonePulse(this.audioCtx);
      }, 1200);
      return true;
    } catch {
      this.stopFallbackTone();
      return false;
    }
  }

  private playAlarm(fromUserGesture = false): void {
    if (this.isMuted()) return;
    this.audio.loop = true;

    Promise.resolve(this.audio.play())
      .then(() => {
        if (this.isMuted()) {
          this.audio.pause();
          return;
        }
        this.stopFallbackTone();
        this.audioBlocked.set(false);
        this.cdr.detectChanges();
      })
      .catch(async (err) => {
        if (this.isMuted()) return;
        const errName = (err as { name?: string } | null)?.name;
        if (errName === 'NotAllowedError' && !fromUserGesture) {
          this.audioBlocked.set(true);
          this.cdr.detectChanges();
          return;
        }
        const started = await this.startFallbackTone();
        this.audioBlocked.set(!started);
        this.cdr.detectChanges();
      });
  }

  enableAlarmAudio(): void {
    if (!this.authService.isLoggedIn() || !this.activeAlarm() || this.isClosing()) return;
    this.isMuted.set(false);
    this.audioBlocked.set(false);
    this.playAlarm(true);
  }

  @HostListener('window:keydown', ['$event'])
  handleKeyboardEvent(event: KeyboardEvent): void {
    if (!this.authService.isLoggedIn() || !this.activeAlarm() || this.isClosing()) return;

    if (event.key === 'Escape') {
      event.preventDefault();
      event.stopImmediatePropagation();
      this.confirmingReject.set(false);
      this.isMuted.set(true);
      this.audioBlocked.set(false);
      this.stopAlarmSound();
      return;
    }

    if (event.key === 'Enter' && !event.ctrlKey && !event.metaKey && !event.altKey) {
      const activeEl = document.activeElement;
      if (activeEl instanceof HTMLButtonElement && activeEl !== this.acceptBtn?.nativeElement) {
        return;
      }
      event.preventDefault();
      this.onAccept();
    }
  }

  toggleMute(): void {
    const nextMuted = !this.isMuted();
    this.isMuted.set(nextMuted);
    if (nextMuted) {
      this.audioBlocked.set(false);
      this.stopAlarmSound();
    } else {
      this.playAlarm(true);
    }
  }

  isLocationPending(): boolean {
    return this.activeAlarm()?.location === 'Standort wird ermittelt...';
  }

  requestReject(): void {
    if (!this.authService.isLoggedIn() || !this.activeAlarm() || this.isClosing()) return;
    this.confirmingReject.set(true);
  }

  cancelReject(): void {
    this.confirmingReject.set(false);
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

  private mapAlarmTypeToProtocolType(rawType: string): string {
    const trimmed = rawType?.trim() ?? '';
    if (!trimmed) return '';
    if (PROTOCOL_ALARM_TYPES.has(trimmed)) {
      return trimmed;
    }
    if (trimmed === 'Notfall (App)' || trimmed.toLowerCase() === 'emergency') {
      return 'Medizinischer Notfall';
    }
    return '';
  }

  onAccept() {
    if (!this.authService.isLoggedIn()) return;
    const alarm = this.activeAlarm();
    if (!alarm || this.isClosing()) return;

    this.stopElapsedTimer();
    this.stopAlarmSound();
    this.audioBlocked.set(false);
    this.confirmingReject.set(false);
    this.isClosing.set(true);

    // Notfall in DB anlegen und Protokoll mit Startdaten vorbelegen
    const now = new Date();
    const initialAddress =
      alarm.location === 'Unbekannter Standort' ||
      alarm.location === 'Standort wird ermittelt...' ||
      alarm.location.startsWith('Koordinaten:')
        ? ''
        : alarm.location;
    // Neuer Einsatz -> leerer Maßnahmen-Ablauf
    this.previousFocusedEl = null;
    this.instructionFlow.reset();
    this.callContext.setActiveCallId(alarm.id);
    this.emergencyService.setActiveCallerLocation(alarm.id, alarm.lat, alarm.lng);
    this.emergencyService.createEmergency({
      date: this.formatLocalDate(now),
      time: this.formatLocalTime(now),
      address: initialAddress,
      type: this.mapAlarmTypeToProtocolType(alarm.type),
    });

    // Sende Akzeptanz-Event an den Ersthelfer
    this.signaling.emit('call-accepted', {
      to: alarm.id,
      from: 'controlcenter',
    });

    // Informiere lokale Komponenten (z.B. VideoCall) dass der User akzeptiert hat
    try {
      this.callContext.acceptCall();
    } catch (e) {
      /* best-effort */
    }

    this.emergencyService.isActive.set(true);

    this.closeTimer = setTimeout(() => {
      this.closeTimer = undefined;
      this.isClosing.set(false);
      this.alarmService.clearAlarm();
      this.cdr.detectChanges();

      this.router.navigate(['/emergency-page']).catch(() => {
        console.warn('Zielseite /emergency-page konnte nicht geladen werden.');
        this.alarmService.clearAlarm();
      });
    }, ALARM_EXIT_DURATION_MS);
  }

  onReject() {
    if (!this.authService.isLoggedIn()) return;
    const alarm = this.activeAlarm();
    if (!alarm || this.isClosing()) return;

    this.stopElapsedTimer();
    this.stopAlarmSound();
    this.audioBlocked.set(false);
    this.confirmingReject.set(false);
    this.isClosing.set(true);

    // Sende Ablehnungs-Event an den Ersthelfer
    this.signaling.emit('call-rejected', {
      to: alarm.id,
      from: 'controlcenter',
      reason: 'declined',
    });

    this.closeTimer = setTimeout(() => {
      const restoreTarget = this.previousFocusedEl;
      this.previousFocusedEl = null;
      this.closeTimer = undefined;
      this.isClosing.set(false);
      this.alarmService.clearAlarm();
      this.cdr.detectChanges();
      if (restoreTarget?.isConnected) {
        restoreTarget.focus();
      }
    }, ALARM_EXIT_DURATION_MS);
  }

  ngOnDestroy() {
    this.stopElapsedTimer();
    this.stopAlarmSound();
    if (this.audioCtx && this.audioCtx.state !== 'closed') {
      this.audioCtx.close().catch(() => {});
      this.audioCtx = null;
    }
    if (this.closeTimer) {
      clearTimeout(this.closeTimer);
    }
    if (this.focusTimer) {
      clearTimeout(this.focusTimer);
    }
    this.alarmSub?.unsubscribe();
    this.unregisterSignalingListeners();
  }
}
