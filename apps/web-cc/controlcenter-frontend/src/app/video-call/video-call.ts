import {
  Component,
  ElementRef,
  ViewChild,
  inject,
  OnInit,
  OnDestroy,
  signal,
  computed,
  output,
  HostListener,
  effect,
  untracked,
} from '@angular/core';
import { CommonModule } from '@angular/common';
import { MatButton } from '@angular/material/button';
import { MatIcon } from '@angular/material/icon';
import { SignalingService } from '../services/signaling.service';
import { environment } from '../../environments/environment';
import { CallContextService } from '../services/call-context.service';
import { EmergencyService } from '../services/emergency.service';
import {
  PopoutIconName,
  PopoutWindowHandle,
  PopoutWindowService,
  createPopoutIcon,
} from '../services/popout-window.service';
import { Router } from '@angular/router';
import { Subscription, firstValueFrom } from 'rxjs';
import { HttpClient } from '@angular/common/http';

interface TurnCredentialsResponse {
  iceServers: RTCIceServer[];
}

export type WebRtcConnectionState =
  | 'idle'
  | 'connecting'
  | 'live'
  | 'reconnecting'
  | 'degraded'
  | 'failed'
  | 'ended';

export type VideoRotation = 0 | 90 | 180 | 270;

export interface VideoDockStatus {
  connectionState: WebRtcConnectionState;
  badgeLabel: string;
  isRemoteMuted: boolean;
  remoteAudioBlocked: boolean;
  isMicMuted: boolean;
  hasLocalMic: boolean;
  hasError: boolean;
  hasIncoming: boolean;
}

const POPOUT_VIDEO_CSS = `
  .popout-stage {
    background: var(--rg-surface-dark, #0f172a);
    container-type: size;
    overflow: hidden;
  }
  .popout-video-identity {
    display: inline-flex;
    align-items: center;
    gap: 8px;
    min-width: 0;
    max-width: 100%;
    height: 36px;
  }
  .popout-standby {
    background: var(--rg-surface-dark, #0f172a);
    color: #cbd5e1;
  }
  .popout-standby-icon {
    width: 48px;
    height: 48px;
    border-radius: 50%;
    display: flex;
    align-items: center;
    justify-content: center;
    background: rgba(255, 255, 255, 0.06);
    border: 1px solid rgba(255, 255, 255, 0.16);
    color: #94a3b8;
  }
  .popout-standby strong {
    font-size: 0.94rem;
    color: #f8fafc;
  }
  .popout-standby span {
    max-width: 320px;
    line-height: 1.4;
    color: #cbd5e1;
  }
  .popout-standby-actions {
    pointer-events: auto;
    display: flex;
    flex-wrap: wrap;
    justify-content: center;
    gap: 8px;
    margin-top: 6px;
  }
  .popout-live-badge[data-state='connecting'],
  .popout-live-badge[data-state='reconnecting'] {
    background: var(--rg-primary, #2353a1);
  }
  .popout-live-badge[data-state='live'] {
    background: var(--rg-danger, #dc2626);
  }
  .popout-live-badge[data-state='degraded'] {
    background: #b45309;
  }
  .popout-live-badge[data-state='failed'],
  .popout-live-badge[data-state='ended'] {
    background: #475569;
  }
  .popout-video {
    width: 100%;
    height: 100%;
    object-fit: contain;
    background: var(--rg-surface-dark, #0f172a);
    display: block;
    transform-origin: center center;
    transition: transform 150ms ease-out;
  }
  .popout-video[data-rotation='0'] {
    transform: none;
  }
  .popout-video[data-rotation='180'] {
    transform: rotate(180deg);
  }
  .popout-video[data-rotation='90'] {
    width: 100cqh;
    height: 100cqw;
    max-width: none;
    max-height: none;
    flex-shrink: 0;
    transform: rotate(90deg);
  }
  .popout-video[data-rotation='270'] {
    width: 100cqh;
    height: 100cqw;
    max-width: none;
    max-height: none;
    flex-shrink: 0;
    transform: rotate(270deg);
  }
  .popout-btn.is-warning::before {
    content: '';
    position: absolute;
    top: 4px;
    right: 4px;
    width: 7px;
    height: 7px;
    border-radius: 50%;
    background: #d97706;
    border: 1px solid #ffffff;
  }
  .popout-bottom-stack {
    position: absolute;
    left: 12px;
    right: 12px;
    bottom: 12px;
    z-index: 14;
    display: flex;
    flex-direction: column;
    align-items: stretch;
    gap: 8px;
    pointer-events: none;
  }
  .popout-bottom-stack > * {
    pointer-events: auto;
  }
  .popout-audio-unlock-banner {
    display: flex;
    align-items: center;
    justify-content: space-between;
    flex-wrap: wrap;
    gap: 10px;
    padding: 10px 14px;
    border-radius: var(--rg-radius-md, 8px);
    background: rgba(15, 23, 42, 0.94);
    border: 1px solid rgba(255, 255, 255, 0.22);
    color: #f8fafc;
    font-size: 0.8rem;
    font-weight: 600;
    box-shadow: 0 8px 20px rgba(15, 23, 42, 0.35);
  }
  .popout-audio-unlock-btn {
    background: var(--rg-primary, #2353a1);
    border-color: rgba(255, 255, 255, 0.28);
    color: #ffffff;
  }
  .popout-audio-unlock-btn:hover:not(:disabled) {
    background: var(--rg-primary-dark, #1d4ed8);
    border-color: rgba(255, 255, 255, 0.45);
    color: #ffffff;
  }
  .popout-alert-text {
    flex: 1 1 180px;
    min-width: 0;
  }
  .popout-alert-actions {
    display: inline-flex;
    align-items: center;
    flex-wrap: wrap;
    gap: 6px;
    flex-shrink: 0;
  }
  .popout-alert-btn {
    position: relative;
    appearance: none;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    gap: 5px;
    min-height: 30px;
    padding: 4px 10px;
    border-radius: 4px;
    border: 1px solid currentColor;
    background: rgba(255, 255, 255, 0.16);
    color: inherit;
    font-family: inherit;
    font-size: 0.76rem;
    font-weight: 700;
    text-decoration: none;
    cursor: pointer;
    white-space: nowrap;
  }
  .popout-alert-btn::after {
    content: '';
    position: absolute;
    inset: -7px -2px;
  }
  .popout-alert-bar[data-tone='info'] .popout-alert-btn,
  .popout-alert-bar[data-tone='warning'] .popout-alert-btn {
    background: rgba(15, 23, 42, 0.08);
  }
  .popout-alert-btn.primary,
  .popout-standby-actions .popout-alert-btn.primary {
    background: var(--rg-primary, #2353a1);
    border-color: var(--rg-primary, #2353a1);
    color: #ffffff;
  }
  .popout-standby-actions .popout-alert-btn {
    background: rgba(255, 255, 255, 0.12);
    border-color: rgba(255, 255, 255, 0.28);
    color: #f8fafc;
  }
  .popout-alert-btn:focus-visible {
    outline: 2px solid currentColor;
    outline-offset: 2px;
  }
  .popout-incoming-banner {
    position: absolute;
    top: 12px;
    left: 12px;
    right: 12px;
    z-index: 16;
    display: flex;
    align-items: center;
    justify-content: space-between;
    flex-wrap: wrap;
    gap: 10px;
    padding: 10px 14px;
    border-radius: var(--rg-radius-md, 8px);
    background: #fef2f2;
    border: 1px solid var(--rg-danger-border, #fecaca);
    color: #0f172a;
    box-shadow: 0 8px 20px rgba(15, 23, 42, 0.28);
  }
  .popout-incoming-text {
    display: flex;
    align-items: center;
    gap: 10px;
    min-width: 0;
    flex: 1 1 auto;
  }
  .popout-incoming-meta {
    display: flex;
    flex-direction: column;
    min-width: 0;
    line-height: 1.25;
  }
  .popout-incoming-meta strong {
    font-size: 0.86rem;
    color: #0f172a;
  }
  .popout-incoming-meta span {
    font-size: 0.78rem;
    color: #475569;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .popout-incoming-actions {
    display: flex;
    align-items: center;
    gap: 8px;
    flex-shrink: 0;
  }
  .popout-incoming-accept {
    background: var(--rg-primary, #2353a1);
    border-color: var(--rg-primary, #2353a1);
    color: #ffffff;
  }
  .popout-incoming-accept:hover:not(:disabled) {
    background: var(--rg-primary-dark, #1d4ed8);
    border-color: var(--rg-primary-dark, #1d4ed8);
    color: #ffffff;
  }
  .popout-incoming-reject {
    background: #ffffff;
    border-color: var(--rg-danger-border, #fecaca);
    color: var(--rg-danger-dark, #b91c1c);
  }
  .popout-incoming-reject:hover:not(:disabled) {
    background: var(--rg-danger-soft, #fef2f2);
    border-color: var(--rg-danger, #dc2626);
    color: var(--rg-danger-dark, #b91c1c);
  }
  @media (prefers-reduced-motion: reduce) {
    .popout-video {
      transition: none;
    }
  }
`;

@Component({
  selector: 'app-video-call',
  standalone: true,
  imports: [CommonModule, MatButton, MatIcon],
  templateUrl: './video-call.html',
  styleUrls: ['./video-call.scss'],
})
export class VideoCall implements OnInit, OnDestroy {
  @ViewChild('remoteVideo') remoteVideo!: ElementRef<HTMLVideoElement>;
  @ViewChild('videoWrapper') videoWrapper!: ElementRef<HTMLDivElement>;

  private pc?: RTCPeerConnection;
  public localStream?: MediaStream;

  private serverUrl = environment.signalingUrl;
  private myId = 'controlcenter';

  private readonly incomingFromSignal = signal<string | null>(null);
  private readonly activeCallIdSignal = signal<string | null>(null);

  get incomingFrom(): string | null {
    return this.incomingFromSignal();
  }
  set incomingFrom(value: string | null) {
    this.incomingFromSignal.set(value);
    this.syncPopoutIncoming();
  }

  get activeCallId(): string | null {
    return this.activeCallIdSignal();
  }
  set activeCallId(value: string | null) {
    this.activeCallIdSignal.set(value);
  }

  pendingOffer: any = null;
  readonly streamAspectRatio = signal<number | null>(null);
  readonly orientationMode = signal<'portrait' | 'landscape'>('portrait');
  readonly videoRotation = signal<VideoRotation>(0);
  readonly isPopoutFullscreen = signal<boolean>(false);
  readonly orientationChange = output<'portrait' | 'landscape'>();
  readonly popoutChange = output<boolean>();
  readonly statusChange = output<VideoDockStatus>();
  readonly isPoppedOut = signal<boolean>(false);
  readonly popoutBlocked = signal<boolean>(false);

  // WebRTC & Audio/Mic Signals (F4, F5, F23, F24, F27)
  readonly connectionState = signal<WebRtcConnectionState>('idle');
  readonly connectionMessage = signal<string | null>(null);
  readonly hasVideoTrack = signal<boolean>(false);
  readonly hasAudioTrack = signal<boolean>(false);
  readonly isRemoteMuted = signal<boolean>(false);
  readonly remoteAudioBlocked = signal<boolean>(false);
  readonly isMicMuted = signal<boolean>(false);
  readonly hasLocalMic = signal<boolean>(false);
  readonly micError = signal<string | null>(null);
  readonly lastCallerId = signal<string | null>(null);

  readonly callerDisplayLabel = computed(() => {
    const name = this.emergencyService.protocol().callerName?.trim();
    return name || 'Ersthelfer';
  });

  readonly callbackNumber = computed(() => {
    return this.emergencyService.protocol().callbackNumber?.trim() || '';
  });

  readonly statusBadgeLabel = computed(() => {
    switch (this.connectionState()) {
      case 'live':
        return 'LIVE';
      case 'connecting':
        return 'VERBINDE…';
      case 'reconnecting':
        return 'VERBINDUNG…';
      case 'degraded':
        return 'NUR AUDIO';
      case 'failed':
        return 'FEHLER';
      case 'ended':
        return 'GETRENNT';
      default:
        return '';
    }
  });

  readonly canAttemptReconnect = computed(() => {
    const state = this.connectionState();
    const targetCaller = this.activeCallIdSignal() ?? this.lastCallerId();
    return Boolean(targetCaller) && (state === 'reconnecting' || state === 'failed' || state === 'ended');
  });

  private naturalOrientation: 'portrait' | 'landscape' = 'portrait';
  private popoutHandle: PopoutWindowHandle | null = null;
  private popoutHeadingEl: HTMLElement | null = null;
  private popoutVideoEl: HTMLVideoElement | null = null;
  private popoutStandbyEl: HTMLElement | null = null;
  private popoutStandbyIconEl: HTMLElement | null = null;
  private popoutStandbyTitleEl: HTMLElement | null = null;
  private popoutStandbySubEl: HTMLElement | null = null;
  private popoutStandbyActionsEl: HTMLElement | null = null;
  private popoutLiveOverlayEl: HTMLElement | null = null;
  private popoutLiveBadgeEl: HTMLElement | null = null;
  private popoutLiveDotEl: HTMLElement | null = null;
  private popoutLiveBadgeTextEl: HTMLElement | null = null;
  private popoutCallerLabelEl: HTMLElement | null = null;
  private popoutMediaGroupEl: HTMLElement | null = null;
  private popoutSpeakerBtnEl: HTMLButtonElement | null = null;
  private popoutMicBtnEl: HTMLButtonElement | null = null;
  private popoutRotateBtnEl: HTMLButtonElement | null = null;
  private popoutFullscreenBtnEl: HTMLButtonElement | null = null;
  private popoutIncomingBannerEl: HTMLElement | null = null;
  private popoutIncomingCallerEl: HTMLElement | null = null;
  private popoutAudioUnlockBannerEl: HTMLElement | null = null;
  private popoutConnectionAlertEl: HTMLElement | null = null;
  private popoutConnectionAlertTextEl: HTMLElement | null = null;
  private popoutConnectionAlertActionsEl: HTMLElement | null = null;
  private popoutMicAlertEl: HTMLElement | null = null;
  private popoutMicAlertTextEl: HTMLElement | null = null;
  private popoutMicAlertActionsEl: HTMLElement | null = null;
  private popoutDocCleanup?: () => void;
  private lastStandbyIcon = '';
  private lastStandbyActionsSig = '';
  private lastConnAlertActionsSig = '';
  private lastMicAlertSig = '';

  readonly effectiveAspectRatio = computed(() => {
    const rawRatio = this.streamAspectRatio();
    const isQuarterTurn = this.videoRotation() === 90 || this.videoRotation() === 270;
    const ratio =
      rawRatio !== null && rawRatio > 0 ? (isQuarterTurn ? 1 / rawRatio : rawRatio) : null;
    if (this.orientationMode() === 'landscape') {
      if (ratio !== null && ratio > 1) {
        return Math.min(Math.max(ratio, 4 / 3), 21 / 9);
      }
      return 16 / 9;
    }
    if (ratio !== null && ratio > 0 && ratio < 1) {
      return Math.min(Math.max(ratio, 9 / 20), 3 / 4);
    }
    return 9 / 16;
  });

  // TEMP: Preview-Modus für Styling – auf false setzen wenn fertig
  private readonly PREVIEW_MODE = false;

  // Lokale Warteschlange
  private iceCandidateQueue: any[] = [];
  private isRemoteDescriptionSet = false;
  private pendingOfferSubscription?: Subscription;
  private acceptSubscription?: Subscription;
  private readonly onIceCandidate = async (p: any) => {
    if (!p.candidate) return;
    if (this.pc && this.isRemoteDescriptionSet) {
      try {
        await this.pc.addIceCandidate(new RTCIceCandidate(p.candidate));
      } catch (e) {
        console.warn('⚠️ [WebRTC] Fehler beim Hinzufügen des ICE Candidates:', e);
      }
    } else {
      this.iceCandidateQueue.push(p.candidate);
    }
  };
  private readonly onCallEnd = () => {
    console.log('🛑 [Signal] Gegenseite (Handy) hat den Anruf beendet.');
    this.closeConnection(
      'ended',
      'Ersthelfer hat die Verbindung getrennt. Das Einsatzprotokoll bleibt aktiv.',
    );
  };

  private signaling = inject(SignalingService);
  private callContext = inject(CallContextService);
  private emergencyService = inject(EmergencyService);
  private popoutService = inject(PopoutWindowService);
  private router = inject(Router);
  private http = inject(HttpClient);

  constructor() {
    effect(() => {
      const label = this.callerDisplayLabel();
      untracked(() => {
        if (this.popoutCallerLabelEl) {
          this.popoutCallerLabelEl.textContent = label;
          this.popoutCallerLabelEl.title = label;
        }
        if (this.popoutIncomingCallerEl) {
          this.popoutIncomingCallerEl.textContent = label;
        }
      });
    });

    effect(() => {
      const state = this.connectionState();
      const status: VideoDockStatus = {
        connectionState: state,
        badgeLabel: this.statusBadgeLabel(),
        isRemoteMuted: this.isRemoteMuted(),
        remoteAudioBlocked: this.remoteAudioBlocked(),
        isMicMuted: this.isMicMuted(),
        hasLocalMic: this.hasLocalMic(),
        hasError:
          Boolean(this.micError()) ||
          state === 'failed' ||
          state === 'ended' ||
          state === 'reconnecting',
        hasIncoming: Boolean(this.incomingFromSignal()) && !this.activeCallIdSignal(),
      };
      untracked(() => this.statusChange.emit(status));
    });
  }

  ngOnInit() {
    if (this.PREVIEW_MODE) {
      this.activeCallId = 'VORSCHAU – Echtzeit-Stream';
      this.connectionState.set('connecting');
      navigator.mediaDevices
        .getUserMedia({ video: true, audio: false })
        .then((stream) => {
          setTimeout(() => {
            if (this.remoteVideo?.nativeElement) {
              this.remoteVideo.nativeElement.srcObject = stream;
              this.hasVideoTrack.set(true);
              this.connectionState.set('live');
              this.playRemoteMedia(this.remoteVideo.nativeElement, true);
              this.syncPopoutStream();
            }
          }, 100);
        })
        .catch(() => {
          console.warn('[PREVIEW] Kein Kamera-Zugriff – Video bleibt leer.');
        });
      return;
    }

    this.initSignaling();

    this.pendingOfferSubscription = this.callContext.getPendingOffer$().subscribe((offer) => {
      if (offer) {
        this.incomingFrom = offer.from;
        this.pendingOffer = offer.sdp;
        if (this.callContext.getAcceptedValue() && !this.activeCallId) {
          this.startAcceptedOffer(offer);
        }
      } else {
        this.incomingFrom = null;
        this.pendingOffer = null;
      }
    });

    this.acceptSubscription = this.callContext.getAccept$().subscribe(() => {
      const pending = this.callContext.getPendingOffer();
      if (pending) this.startAcceptedOffer(pending);
    });
  }

  ngOnDestroy() {
    this.pendingOfferSubscription?.unsubscribe();
    this.acceptSubscription?.unsubscribe();
    this.signaling.off('ice-candidate', this.onIceCandidate);
    this.signaling.off('call-end', this.onCallEnd);
    if (this.activeCallId) {
      this.signaling.emit('call-end', { to: this.activeCallId, from: this.myId });
    }
    this.closeVideoPopout(false);
    this.closeConnection('idle', null);
  }

  private initSignaling() {
    this.signaling.connect(this.serverUrl, this.myId);
    this.signaling.on('ice-candidate', this.onIceCandidate);
    this.signaling.on('call-end', this.onCallEnd);
  }

  async acceptCall() {
    if (this.incomingFrom && this.pendingOffer) {
      const callerId = this.incomingFrom;
      const offer = this.pendingOffer;

      this.activeCallId = callerId;
      this.lastCallerId.set(callerId);
      this.callContext.setActiveCallId(callerId);
      this.connectionState.set('connecting');
      this.connectionMessage.set('Verbinde mit Ersthelfer…');
      this.remoteAudioBlocked.set(false);
      this.syncPopoutStream();
      this.incomingFrom = null;
      this.pendingOffer = null;
      this.callContext.clearPendingOffer();

      await this.processOffer(callerId, offer);
    }
  }

  async processOffer(from: string, sdp: any) {
    try {
      this.connectionState.set('connecting');
      this.connectionMessage.set('Verbinde mit Ersthelfer…');
      this.lastCallerId.set(from);

      await this.acquireMicrophone();

      let turnIceServers: RTCIceServer[] = [];
      try {
        const turnCredentials = await firstValueFrom(
          this.http.get<TurnCredentialsResponse>(`${environment.apiUrl}/turn/credentials`),
        );
        turnIceServers = Array.isArray(turnCredentials?.iceServers)
          ? turnCredentials.iceServers
          : [];
      } catch (err) {
        console.warn(
          '⚠️ [WebRTC] TURN-Credentials nicht verfügbar – verbinde mit STUN-Fallback.',
          err,
        );
      }

      const pc = new RTCPeerConnection({
        iceServers: [{ urls: 'stun:stun.l.google.com:19302' }, ...turnIceServers],
      });
      this.pc = pc;

      pc.oniceconnectionstatechange = () => this.evaluateConnectionState();
      pc.onconnectionstatechange = () => this.evaluateConnectionState();

      this.localStream?.getTracks().forEach((t) => {
        pc.addTrack(t, this.localStream!);
      });

      pc.ontrack = (ev) => {
        if (this.remoteVideo?.nativeElement) {
          const videoEl = this.remoteVideo.nativeElement;
          let stream: MediaStream;
          if (ev.streams && ev.streams[0]) {
            stream = ev.streams[0];
            videoEl.srcObject = stream;
          } else {
            stream = (videoEl.srcObject as MediaStream) || new MediaStream();
            if (!videoEl.srcObject) {
              videoEl.srcObject = stream;
            }
            stream.addTrack(ev.track);
          }

          this.attachRemoteTrackListeners(ev.track);
          this.syncRemoteTrackFlags(stream);
          this.syncPopoutStream();
          this.evaluateConnectionState();

          setTimeout(() => {
            if (this.remoteVideo?.nativeElement && this.remoteVideo.nativeElement.srcObject) {
              this.playRemoteMedia(
                this.remoteVideo.nativeElement,
                this.isRemoteMuted() || this.isPoppedOut(),
              );
            }
          }, 150);
        }
      };

      pc.onicecandidate = (ev) => {
        if (ev.candidate) {
          this.signaling.emit('ice-candidate', {
            to: from,
            from: this.myId,
            candidate: ev.candidate,
          });
        }
      };

      await pc.setRemoteDescription(new RTCSessionDescription(sdp));
      const localMediaKinds = new Set(
        this.localStream?.getTracks().map((track) => track.kind) ?? [],
      );
      pc.getTransceivers().forEach((transceiver) => {
        transceiver.direction = localMediaKinds.has(transceiver.receiver.track.kind)
          ? 'sendrecv'
          : 'recvonly';
      });

      this.isRemoteDescriptionSet = true;

      while (this.iceCandidateQueue.length > 0) {
        const cand = this.iceCandidateQueue.shift();
        await pc.addIceCandidate(new RTCIceCandidate(cand));
      }

      const earlyCands = this.callContext.getEarlyCandidates();
      if (earlyCands.length > 0) {
        for (const cand of earlyCands) {
          await pc.addIceCandidate(new RTCIceCandidate(cand));
        }
        this.callContext.clearEarlyCandidates();
      }

      const answer = await pc.createAnswer();
      await pc.setLocalDescription(answer);

      this.signaling.emit('call-answer', {
        to: from,
        from: this.myId,
        sdp: pc.localDescription,
      });

      this.evaluateConnectionState();
    } catch (err) {
      console.error('❌ [WebRTC] Fehler während des Verbindungsaufbaus:', err);
      this.signaling.emit('call-end', {
        to: from,
        from: this.myId,
        reason: 'media-setup-failed',
      });
      this.closeConnection(
        'failed',
        'Verbindungsaufbau fehlgeschlagen – bitte erneut verbinden oder Rückruf nutzen.',
      );
    }
  }

  private async acquireMicrophone(): Promise<MediaStream | undefined> {
    if (!navigator.mediaDevices?.getUserMedia) {
      this.hasLocalMic.set(false);
      this.micError.set('Kein Mikrofon verfügbar – Ersthelfer hört Sie nicht (nur Empfang).');
      this.syncPopoutState();
      return undefined;
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: false,
        audio: true,
      });
      this.localStream = stream;
      const muted = this.isMicMuted();
      stream.getAudioTracks().forEach((track) => {
        track.enabled = !muted;
      });
      this.hasLocalMic.set(stream.getAudioTracks().length > 0);
      this.micError.set(null);
      return stream;
    } catch (err) {
      console.warn('⚠️ [Media] Mikrofon nicht verfügbar; empfange den Stream nur.', err);
      this.hasLocalMic.set(false);
      this.micError.set('Kein Mikrofon verfügbar – Ersthelfer hört Sie nicht (nur Empfang).');
      return undefined;
    } finally {
      this.syncPopoutState();
    }
  }

  async retryMicrophone(): Promise<void> {
    if (this.localStream) {
      this.localStream.getTracks().forEach((t) => t.stop());
      this.localStream = undefined;
    }
    const stream = await this.acquireMicrophone();

    if (this.pc && stream) {
      const audioTrack = stream.getAudioTracks()[0];
      if (audioTrack) {
        const audioSender = this.pc.getSenders().find((s) => s.track?.kind === 'audio');
        if (audioSender) {
          await audioSender.replaceTrack(audioTrack).catch(() => {});
        } else {
          this.pc.addTrack(audioTrack, stream);
        }
      }
    }
  }

  toggleMicMute(): void {
    const nextMuted = !this.isMicMuted();
    this.isMicMuted.set(nextMuted);
    this.localStream?.getAudioTracks().forEach((track) => {
      track.enabled = !nextMuted;
    });
    this.syncPopoutState();
  }

  toggleRemoteMute(): void {
    const nextMuted = !this.isRemoteMuted();
    this.isRemoteMuted.set(nextMuted);
    if (nextMuted) {
      this.remoteAudioBlocked.set(false);
    }

    const activeVideo = this.isPoppedOut()
      ? this.popoutVideoEl
      : this.remoteVideo?.nativeElement;
    if (activeVideo) {
      if (activeVideo.srcObject) {
        this.playRemoteMedia(activeVideo, nextMuted);
      } else {
        activeVideo.muted = nextMuted;
      }
    }
    this.syncPopoutState();
  }

  enableRemoteAudio(): void {
    this.isRemoteMuted.set(false);
    this.remoteAudioBlocked.set(false);
    const activeVideo = this.isPoppedOut()
      ? this.popoutVideoEl
      : this.remoteVideo?.nativeElement;
    if (activeVideo) {
      this.playRemoteMedia(activeVideo, false);
    }
    this.syncPopoutState();
  }

  private playRemoteMedia(videoEl: HTMLVideoElement, shouldMute: boolean): void {
    videoEl.muted = shouldMute;
    const playPromise = videoEl.play();
    if (!playPromise || typeof playPromise.then !== 'function') {
      return;
    }

    playPromise
      .then(() => {
        if (!shouldMute) {
          this.remoteAudioBlocked.set(false);
          this.syncPopoutState();
        }
      })
      .catch(() => {
        if (!shouldMute) {
          this.remoteAudioBlocked.set(true);
          videoEl.muted = true;
          videoEl.play().catch(() => {});
          this.syncPopoutState();
        }
      });
  }

  private attachRemoteTrackListeners(track: MediaStreamTrack): void {
    const onTrackChange = () => {
      const stream = this.remoteVideo?.nativeElement?.srcObject as MediaStream | null;
      this.syncRemoteTrackFlags(stream);
      this.evaluateConnectionState();
    };
    track.onmute = onTrackChange;
    track.onunmute = onTrackChange;
    track.onended = onTrackChange;
  }

  private syncRemoteTrackFlags(stream: MediaStream | null): void {
    if (!stream) {
      this.hasVideoTrack.set(false);
      this.hasAudioTrack.set(false);
      return;
    }
    const videoTracks = stream.getVideoTracks();
    const audioTracks = stream.getAudioTracks();
    const hasActiveVideo = videoTracks.some((t) => t.readyState !== 'ended' && !t.muted);
    const hasActiveAudio = audioTracks.some((t) => t.readyState !== 'ended' && !t.muted);
    this.hasVideoTrack.set(hasActiveVideo);
    this.hasAudioTrack.set(hasActiveAudio);
  }

  evaluateConnectionState(): void {
    if (!this.pc) {
      if (this.PREVIEW_MODE && this.hasVideoTrack()) {
        this.connectionState.set('live');
        this.connectionMessage.set(null);
      }
      this.syncPopoutState();
      return;
    }

    const iceState = this.pc.iceConnectionState;
    const connState = this.pc.connectionState;

    if (connState === 'failed' || iceState === 'failed') {
      this.connectionState.set('failed');
      this.connectionMessage.set('Verbindung fehlgeschlagen – Protokoll bleibt aktiv.');
    } else if (connState === 'closed' || iceState === 'closed') {
      const current = this.connectionState();
      if (current !== 'idle' && current !== 'failed') {
        this.connectionState.set('ended');
        this.connectionMessage.set('Verbindung beendet – Einsatzprotokoll bleibt aktiv.');
      }
    } else if (iceState === 'disconnected' || connState === 'disconnected') {
      this.connectionState.set('reconnecting');
      this.connectionMessage.set('Verbindung unterbrochen – Audio/Protokoll bleiben aktiv.');
    } else if (iceState === 'connected' || iceState === 'completed' || connState === 'connected') {
      if (this.hasVideoTrack()) {
        this.connectionState.set('live');
        this.connectionMessage.set(null);
      } else if (this.hasAudioTrack()) {
        this.connectionState.set('degraded');
        this.connectionMessage.set('Nur Audio aktiv – kein Videosignal.');
      } else {
        this.connectionState.set('connecting');
        this.connectionMessage.set('Verbindung steht – warte auf Medienstream…');
      }
    } else if (this.activeCallIdSignal()) {
      this.connectionState.set('connecting');
      this.connectionMessage.set('Verbinde mit Ersthelfer…');
    }

    this.syncPopoutState();
  }

  reconnectCall(): void {
    if (this.pc && this.pc.signalingState !== 'closed' && typeof this.pc.restartIce === 'function') {
      this.pc.restartIce();
      this.connectionState.set('reconnecting');
      this.connectionMessage.set('Verbindung wird wiederhergestellt…');
      this.syncPopoutState();
      return;
    }

    const target = this.activeCallIdSignal() ?? this.lastCallerId();
    if (target) {
      this.connectionState.set('connecting');
      this.connectionMessage.set('Neuer Verbindungsversuch wird angefordert…');
      this.signaling.emit('call-reconnect', { to: target, from: this.myId });
      this.syncPopoutState();
    }
  }

  rejectCall() {
    if (this.incomingFrom) {
      this.signaling.emit('call-end', { to: this.incomingFrom, from: this.myId });
    }
    this.callContext.clearPendingOffer();
    this.closeConnection('idle', null);
  }

  onVideoMetadata() {
    const video = this.remoteVideo?.nativeElement;
    if (!video) return;
    const w = video.videoWidth;
    const h = video.videoHeight;
    if (w > 0 && h > 0) {
      const stream = video.srcObject as MediaStream | null;
      const allVideoMutedOrEnded =
        stream &&
        stream.getVideoTracks().length > 0 &&
        stream.getVideoTracks().every((t) => t.readyState === 'ended' || t.muted);
      if (!allVideoMutedOrEnded) {
        this.hasVideoTrack.set(true);
      }

      this.streamAspectRatio.set(w / h);
      this.naturalOrientation = w > h ? 'landscape' : 'portrait';
      this.syncEffectiveOrientation(false);
      this.evaluateConnectionState();
    }
  }

  private syncEffectiveOrientation(resizePopup = false): void {
    const isQuarterTurn = this.videoRotation() === 90 || this.videoRotation() === 270;
    const effective: 'portrait' | 'landscape' = isQuarterTurn
      ? this.naturalOrientation === 'portrait'
        ? 'landscape'
        : 'portrait'
      : this.naturalOrientation;

    if (this.orientationMode() !== effective) {
      this.orientationMode.set(effective);
      this.orientationChange.emit(effective);
    }

    if (resizePopup && this.popoutHandle?.isOpen() && !this.isPopoutFullscreen()) {
      try {
        const isLandscape = effective === 'landscape';
        this.popoutHandle.window.resizeTo(isLandscape ? 960 : 460, isLandscape ? 560 : 800);
      } catch {
        // Ignore if browser restricts programmatic window resize
      }
    }
  }

  rotateVideo() {
    const next = ((this.videoRotation() + 90) % 360) as VideoRotation;
    this.videoRotation.set(next);
    this.syncEffectiveOrientation(true);
    this.syncPopoutVideoTransform();
  }

  togglePopoutFullscreen() {
    const doc = this.popoutHandle?.document as
      | (Document & {
          fullscreenElement?: Element | null;
          exitFullscreen?: () => Promise<void>;
        })
      | undefined;
    if (!doc) return;

    const root = doc.documentElement as HTMLElement & {
      requestFullscreen?: () => Promise<void>;
    };
    if (doc.fullscreenElement) {
      this.isPopoutFullscreen.set(false);
      this.syncPopoutTools();
      doc.exitFullscreen?.().catch(() => {});
    } else if (typeof root?.requestFullscreen === 'function') {
      this.isPopoutFullscreen.set(true);
      this.syncPopoutTools();
      root
        .requestFullscreen()
        .catch(() => {
          this.isPopoutFullscreen.set(false);
          this.syncPopoutTools();
        });
    }
  }

  standbyTitleText(state: WebRtcConnectionState = this.connectionState()): string {
    switch (state) {
      case 'connecting':
        return 'Verbindung wird aufgebaut';
      case 'reconnecting':
        return 'Verbindung unterbrochen';
      case 'degraded':
        return 'Nur Audio-Verbindung aktiv';
      case 'failed':
        return 'Verbindung fehlgeschlagen';
      case 'ended':
        return 'Verbindung beendet';
      default:
        return 'Warte auf Video-Feed';
    }
  }

  @HostListener('window:beforeunload')
  onWindowBeforeUnload() {
    this.closeVideoPopout(false);
  }

  dismissPopoutBlocked() {
    this.popoutBlocked.set(false);
  }

  toggleVideoPopout() {
    if (this.isPoppedOut()) {
      this.closeVideoPopout(true);
    } else {
      this.openVideoPopout();
    }
  }

  openVideoPopout() {
    if (this.popoutHandle && this.popoutHandle.isOpen()) {
      this.popoutHandle.focus();
      this.isPoppedOut.set(true);
      this.syncPopoutStream();
      return;
    }

    const isLandscape = this.orientationMode() === 'landscape';
    const width = isLandscape ? 960 : 460;
    const height = isLandscape ? 560 : 800;
    const features =
      `popup=yes,resizable=yes,scrollbars=no,menubar=no,toolbar=no,location=no,status=no,width=${width},height=${height}`;

    let handleRef: PopoutWindowHandle | null = null;
    handleRef = this.popoutService.openPopout({
      windowName: 'rg-live-video-popout',
      features,
      title: 'RescueGuide+ – Live-Video',
      headingText: 'Live-Video',
      shellUrl: 'popout.html',
      showBrandLogo: false,
      compactHeader: true,
      closeOnEscape: false,
      extraCss: POPOUT_VIDEO_CSS,
      onReady: (readyHandle) => {
        this.popoutHandle = readyHandle;
        this.populatePopoutDocument(readyHandle);
        if (this.remoteVideo?.nativeElement) {
          this.remoteVideo.nativeElement.muted = true;
        }
        this.syncPopoutStream();
        this.syncPopoutState();
      },
      onClose: () => this.handlePopoutClosed(),
    });

    if (!handleRef) {
      this.popoutBlocked.set(true);
      return;
    }

    this.popoutBlocked.set(false);
    this.popoutHandle = handleRef;
    if (!this.isPoppedOut()) {
      this.isPoppedOut.set(true);
      this.popoutChange.emit(true);
    }

    if (this.remoteVideo?.nativeElement) {
      this.remoteVideo.nativeElement.muted = true;
    }

    handleRef.focus();
  }

  focusVideoPopout() {
    if (this.popoutHandle && this.popoutHandle.isOpen()) {
      this.popoutHandle.focus();
    } else {
      this.handlePopoutClosed();
    }
  }

  closeVideoPopout(focusOpener = false) {
    const handle = this.popoutHandle;
    if (handle) {
      handle.close();
    } else {
      this.handlePopoutClosed();
    }
    if (focusOpener) {
      try {
        window.focus();
      } catch {
        // Ignore browser focus restrictions
      }
    }
  }

  private handlePopoutClosed() {
    this.popoutDocCleanup?.();
    this.popoutDocCleanup = undefined;
    this.popoutHandle = null;
    this.popoutHeadingEl = null;
    this.popoutVideoEl = null;
    this.popoutStandbyEl = null;
    this.popoutStandbyIconEl = null;
    this.popoutStandbyTitleEl = null;
    this.popoutStandbySubEl = null;
    this.popoutStandbyActionsEl = null;
    this.popoutLiveOverlayEl = null;
    this.popoutLiveBadgeEl = null;
    this.popoutLiveDotEl = null;
    this.popoutLiveBadgeTextEl = null;
    this.popoutCallerLabelEl = null;
    this.popoutMediaGroupEl = null;
    this.popoutSpeakerBtnEl = null;
    this.popoutMicBtnEl = null;
    this.popoutRotateBtnEl = null;
    this.popoutFullscreenBtnEl = null;
    this.popoutIncomingBannerEl = null;
    this.popoutIncomingCallerEl = null;
    this.popoutAudioUnlockBannerEl = null;
    this.popoutConnectionAlertEl = null;
    this.popoutConnectionAlertTextEl = null;
    this.popoutConnectionAlertActionsEl = null;
    this.popoutMicAlertEl = null;
    this.popoutMicAlertTextEl = null;
    this.popoutMicAlertActionsEl = null;
    this.lastStandbyIcon = '';
    this.lastStandbyActionsSig = '';
    this.lastConnAlertActionsSig = '';
    this.lastMicAlertSig = '';
    this.isPopoutFullscreen.set(false);

    if (this.isPoppedOut()) {
      this.isPoppedOut.set(false);
      this.popoutChange.emit(false);
      const video = this.remoteVideo?.nativeElement;
      if (video?.srcObject) {
        this.playRemoteMedia(video, this.isRemoteMuted());
      }
    }
  }

  private populatePopoutDocument(handle: PopoutWindowHandle) {
    this.popoutDocCleanup?.();
    this.popoutDocCleanup = undefined;

    const doc = handle.document;
    this.lastStandbyIcon = '';
    this.lastStandbyActionsSig = '';
    this.lastConnAlertActionsSig = '';
    this.lastMicAlertSig = '';

    const liveOverlay = doc.createElement('div');
    liveOverlay.className = 'popout-video-identity';
    const liveBadge = doc.createElement('span');
    liveBadge.className = 'popout-live-badge';
    liveBadge.setAttribute('aria-live', 'polite');
    liveBadge.setAttribute('aria-atomic', 'true');
    const liveDot = doc.createElement('span');
    liveDot.className = 'live-pulse-dot';
    liveDot.setAttribute('aria-hidden', 'true');
    const liveBadgeText = doc.createElement('span');
    liveBadgeText.className = 'popout-live-badge-text';
    liveBadge.append(liveDot, liveBadgeText);

    const callerLabel = doc.createElement('span');
    callerLabel.className = 'popout-caller';
    liveOverlay.append(liveBadge, callerLabel);
    handle.titleGroupEl.appendChild(liveOverlay);

    const mediaGroup = doc.createElement('div');
    mediaGroup.className = 'popout-media-group';
    mediaGroup.setAttribute('role', 'group');
    mediaGroup.setAttribute('aria-label', 'Audio und Mikrofon');

    const speakerBtn = doc.createElement('button');
    speakerBtn.type = 'button';
    speakerBtn.className = 'popout-btn popout-icon-btn popout-speaker-btn';
    speakerBtn.addEventListener('click', () => {
      if (this.remoteAudioBlocked()) {
        this.enableRemoteAudio();
      } else {
        this.toggleRemoteMute();
      }
    });

    const micBtn = doc.createElement('button');
    micBtn.type = 'button';
    micBtn.className = 'popout-btn popout-icon-btn popout-mic-btn';
    micBtn.addEventListener('click', () => {
      if (this.hasLocalMic()) {
        this.toggleMicMute();
      } else {
        void this.retryMicrophone();
      }
    });

    mediaGroup.append(speakerBtn, micBtn);

    const toolsGroup = doc.createElement('div');
    toolsGroup.className = 'popout-tools-group';
    toolsGroup.setAttribute('role', 'group');
    toolsGroup.setAttribute('aria-label', 'Videowerkzeuge');

    const rotateBtn = doc.createElement('button');
    rotateBtn.type = 'button';
    rotateBtn.className = 'popout-btn popout-icon-btn popout-rotate-btn';
    rotateBtn.title = 'Video um 90° drehen (R)';
    rotateBtn.setAttribute('aria-label', 'Video um 90 Grad drehen');
    rotateBtn.appendChild(createPopoutIcon(doc, 'rotate_right'));
    rotateBtn.addEventListener('click', () => this.rotateVideo());

    const fullscreenBtn = doc.createElement('button');
    fullscreenBtn.type = 'button';
    fullscreenBtn.className = 'popout-btn popout-icon-btn popout-fullscreen-btn';
    fullscreenBtn.title = 'Vollbild umschalten (F)';
    fullscreenBtn.setAttribute('aria-label', 'Vollbild umschalten');
    fullscreenBtn.setAttribute('aria-pressed', 'false');
    fullscreenBtn.appendChild(createPopoutIcon(doc, 'fullscreen'));
    fullscreenBtn.addEventListener('click', () => this.togglePopoutFullscreen());

    toolsGroup.append(rotateBtn, fullscreenBtn);

    const returnBtn = doc.createElement('button');
    returnBtn.type = 'button';
    returnBtn.className = 'popout-return-btn';
    returnBtn.title = 'Live-Video im Hauptfenster andocken';
    returnBtn.setAttribute('aria-label', 'Live-Video im Hauptfenster andocken');
    const returnLabel = doc.createElement('span');
    returnLabel.textContent = 'Andocken';
    returnBtn.append(createPopoutIcon(doc, 'close_fullscreen'), returnLabel);
    returnBtn.addEventListener('click', () => this.closeVideoPopout(true));

    handle.headerActionsEl.appendChild(returnBtn);
    handle.controlsEl.append(mediaGroup, toolsGroup);

    const video = doc.createElement('video');
    video.className = 'popout-video';
    video.autoplay = true;
    video.playsInline = true;
    video.muted = this.isRemoteMuted();
    video.setAttribute('data-rotation', String(this.videoRotation()));
    video.setAttribute('aria-label', 'Live-Video vom Ersthelfer');

    const incomingBanner = doc.createElement('div');
    incomingBanner.className = 'popout-incoming-banner';
    incomingBanner.setAttribute('role', 'region');
    incomingBanner.setAttribute('aria-label', 'Eingehender Notruf-Stream');
    incomingBanner.style.display = 'none';

    const incomingText = doc.createElement('div');
    incomingText.className = 'popout-incoming-text';
    const incomingBubble = doc.createElement('div');
    incomingBubble.className = 'popout-icon-bubble is-danger';
    incomingBubble.appendChild(createPopoutIcon(doc, 'phone_in_talk'));
    const incomingMeta = doc.createElement('div');
    incomingMeta.className = 'popout-incoming-meta';
    const incomingHeading = doc.createElement('strong');
    incomingHeading.textContent = 'Eingehender Notruf-Stream';
    const incomingCaller = doc.createElement('span');
    incomingCaller.className = 'popout-incoming-caller';
    incomingMeta.append(incomingHeading, incomingCaller);
    incomingText.append(incomingBubble, incomingMeta);

    const incomingActions = doc.createElement('div');
    incomingActions.className = 'popout-incoming-actions';
    const incomingAcceptBtn = doc.createElement('button');
    incomingAcceptBtn.type = 'button';
    incomingAcceptBtn.className = 'popout-btn popout-incoming-accept';
    const acceptText = doc.createElement('span');
    acceptText.textContent = 'Annehmen';
    incomingAcceptBtn.append(createPopoutIcon(doc, 'videocam'), acceptText);
    incomingAcceptBtn.addEventListener('click', () => {
      void this.acceptCall();
    });
    const incomingRejectBtn = doc.createElement('button');
    incomingRejectBtn.type = 'button';
    incomingRejectBtn.className = 'popout-btn popout-incoming-reject';
    const rejectText = doc.createElement('span');
    rejectText.textContent = 'Ablehnen';
    incomingRejectBtn.append(createPopoutIcon(doc, 'close'), rejectText);
    incomingRejectBtn.addEventListener('click', () => this.rejectCall());
    incomingActions.append(incomingAcceptBtn, incomingRejectBtn);
    incomingBanner.append(incomingText, incomingActions);

    const standby = doc.createElement('div');
    standby.className = 'popout-standby';
    const standbyIcon = doc.createElement('div');
    standbyIcon.className = 'popout-standby-icon';
    standbyIcon.appendChild(createPopoutIcon(doc, 'videocam'));
    const standbyTitle = doc.createElement('strong');
    standbyTitle.textContent = 'Warte auf Video-Feed';
    const standbySub = doc.createElement('span');
    standbySub.textContent = 'Sobald der Ersthelfer streamt, erscheint das Bild automatisch hier.';
    const standbyActions = doc.createElement('div');
    standbyActions.className = 'popout-standby-actions';
    standby.append(standbyIcon, standbyTitle, standbySub, standbyActions);

    const bottomStack = doc.createElement('div');
    bottomStack.className = 'popout-bottom-stack';

    const audioUnlockBanner = doc.createElement('div');
    audioUnlockBanner.className = 'popout-audio-unlock-banner';
    audioUnlockBanner.setAttribute('role', 'alert');
    audioUnlockBanner.style.display = 'none';
    const audioUnlockMsg = doc.createElement('span');
    audioUnlockMsg.textContent = 'Browser blockiert automatische Tonwiedergabe.';
    const audioUnlockBtn = doc.createElement('button');
    audioUnlockBtn.type = 'button';
    audioUnlockBtn.className = 'popout-btn popout-audio-unlock-btn';
    audioUnlockBtn.appendChild(createPopoutIcon(doc, 'volume_up'));
    const audioUnlockLabel = doc.createElement('span');
    audioUnlockLabel.textContent = 'Ton aktivieren';
    audioUnlockBtn.appendChild(audioUnlockLabel);
    audioUnlockBtn.addEventListener('click', () => this.enableRemoteAudio());
    audioUnlockBanner.append(audioUnlockMsg, audioUnlockBtn);

    const connectionAlert = doc.createElement('div');
    connectionAlert.className = 'popout-alert-bar popout-connection-alert';
    connectionAlert.style.display = 'none';
    const connectionAlertText = doc.createElement('span');
    connectionAlertText.className = 'popout-alert-text';
    const connectionAlertActions = doc.createElement('div');
    connectionAlertActions.className = 'popout-alert-actions';
    connectionAlert.append(connectionAlertText, connectionAlertActions);

    const micAlert = doc.createElement('div');
    micAlert.className = 'popout-alert-bar popout-mic-alert';
    micAlert.setAttribute('data-tone', 'warning');
    micAlert.setAttribute('role', 'alert');
    micAlert.style.display = 'none';
    const micAlertText = doc.createElement('span');
    micAlertText.className = 'popout-alert-text';
    const micAlertActions = doc.createElement('div');
    micAlertActions.className = 'popout-alert-actions';
    micAlert.append(micAlertText, micAlertActions);

    bottomStack.append(audioUnlockBanner, connectionAlert, micAlert);
    handle.stageEl.append(video, incomingBanner, standby, bottomStack);

    const onKeyDown = (event: KeyboardEvent) => {
      if (event.defaultPrevented || event.ctrlKey || event.altKey || event.metaKey) return;
      const target = event.target as HTMLElement | null;
      const tag = target?.tagName?.toLowerCase();
      if (tag === 'input' || tag === 'textarea' || tag === 'select' || target?.isContentEditable) {
        return;
      }

      const key = event.key.toLowerCase();
      const hasCall = Boolean(this.activeCallIdSignal()) || this.connectionState() !== 'idle';
      if (key === 'm' && hasCall) {
        event.preventDefault();
        if (this.hasLocalMic()) {
          this.toggleMicMute();
        } else {
          void this.retryMicrophone();
        }
      } else if (key === 't' && hasCall) {
        event.preventDefault();
        this.toggleRemoteMute();
      } else if (key === 'r') {
        event.preventDefault();
        this.rotateVideo();
      } else if (key === 'f') {
        event.preventDefault();
        this.togglePopoutFullscreen();
      }
    };

    const onFullscreenChange = () => {
      const fsDoc = doc as Document & { fullscreenElement?: Element | null };
      this.isPopoutFullscreen.set(Boolean(fsDoc.fullscreenElement));
      this.syncPopoutTools();
    };

    doc.addEventListener?.('keydown', onKeyDown);
    doc.addEventListener?.('fullscreenchange', onFullscreenChange);
    this.popoutDocCleanup = () => {
      doc.removeEventListener?.('keydown', onKeyDown);
      doc.removeEventListener?.('fullscreenchange', onFullscreenChange);
    };

    this.popoutHeadingEl = handle.headingEl;
    this.popoutVideoEl = video;
    this.popoutStandbyEl = standby;
    this.popoutStandbyIconEl = standbyIcon;
    this.popoutStandbyTitleEl = standbyTitle;
    this.popoutStandbySubEl = standbySub;
    this.popoutStandbyActionsEl = standbyActions;
    this.popoutLiveOverlayEl = liveOverlay;
    this.popoutLiveBadgeEl = liveBadge;
    this.popoutLiveDotEl = liveDot;
    this.popoutLiveBadgeTextEl = liveBadgeText;
    this.popoutCallerLabelEl = callerLabel;
    this.popoutMediaGroupEl = mediaGroup;
    this.popoutSpeakerBtnEl = speakerBtn;
    this.popoutMicBtnEl = micBtn;
    this.popoutRotateBtnEl = rotateBtn;
    this.popoutFullscreenBtnEl = fullscreenBtn;
    this.popoutIncomingBannerEl = incomingBanner;
    this.popoutIncomingCallerEl = incomingCaller;
    this.popoutAudioUnlockBannerEl = audioUnlockBanner;
    this.popoutConnectionAlertEl = connectionAlert;
    this.popoutConnectionAlertTextEl = connectionAlertText;
    this.popoutConnectionAlertActionsEl = connectionAlertActions;
    this.popoutMicAlertEl = micAlert;
    this.popoutMicAlertTextEl = micAlertText;
    this.popoutMicAlertActionsEl = micAlertActions;

    this.syncPopoutVideoTransform();
    this.syncPopoutTools();
  }

  private syncPopoutVideoTransform() {
    if (this.popoutVideoEl) {
      this.popoutVideoEl.setAttribute('data-rotation', String(this.videoRotation()));
    }
    this.syncPopoutTools();
  }

  private syncPopoutTools() {
    const doc = this.popoutHandle?.document;
    if (!doc) return;

    const rotation = this.videoRotation();
    if (this.popoutRotateBtnEl) {
      this.popoutRotateBtnEl.classList.toggle('is-active', rotation !== 0);
      this.popoutRotateBtnEl.setAttribute('aria-pressed', String(rotation !== 0));
      const rotateLabel =
        rotation === 0
          ? 'Video um 90 Grad drehen'
          : `Video um 90 Grad weiterdrehen (aktuell ${rotation} Grad)`;
      this.popoutRotateBtnEl.setAttribute('aria-label', rotateLabel);
      this.popoutRotateBtnEl.title = `${rotateLabel} (R)`;
    }

    if (this.popoutFullscreenBtnEl) {
      const fs = this.isPopoutFullscreen();
      const nextIcon: PopoutIconName = fs ? 'fullscreen_exit' : 'fullscreen';
      if (this.popoutFullscreenBtnEl.dataset['icon'] !== nextIcon) {
        this.popoutFullscreenBtnEl.dataset['icon'] = nextIcon;
        this.popoutFullscreenBtnEl.replaceChildren(createPopoutIcon(doc, nextIcon));
      }
      this.popoutFullscreenBtnEl.classList.toggle('is-active', fs);
      this.popoutFullscreenBtnEl.setAttribute('aria-pressed', String(fs));
      const fsLabel = fs ? 'Vollbild beenden' : 'Vollbild aktivieren';
      this.popoutFullscreenBtnEl.setAttribute('aria-label', fsLabel);
      this.popoutFullscreenBtnEl.title = `${fsLabel} (F)`;
    }
  }

  private syncPopoutIncoming() {
    if (!this.popoutHandle?.isOpen() || !this.popoutIncomingBannerEl) {
      return;
    }
    const showIncoming = Boolean(this.incomingFromSignal()) && !this.activeCallIdSignal();
    this.popoutIncomingBannerEl.style.display = showIncoming ? 'flex' : 'none';
    if (this.popoutIncomingCallerEl) {
      this.popoutIncomingCallerEl.textContent = this.callerDisplayLabel();
    }
  }

  private renderRecoveryButtons(
    doc: Document,
    container: HTMLElement,
    includeReconnect: boolean,
    callback: string,
  ) {
    container.replaceChildren();
    if (includeReconnect) {
      const reconnectBtn = doc.createElement('button');
      reconnectBtn.type = 'button';
      reconnectBtn.className = 'popout-alert-btn primary';
      const label = doc.createElement('span');
      label.textContent = 'Neu verbinden';
      reconnectBtn.append(createPopoutIcon(doc, 'refresh'), label);
      reconnectBtn.addEventListener('click', () => this.reconnectCall());
      container.appendChild(reconnectBtn);
    }
    if (callback) {
      const callbackLink = doc.createElement('a');
      callbackLink.className = 'popout-alert-btn';
      callbackLink.href = `tel:${callback}`;
      const label = doc.createElement('span');
      label.textContent = 'Rückruf';
      callbackLink.append(createPopoutIcon(doc, 'call'), label);
      container.appendChild(callbackLink);
    }
  }

  private syncPopoutStream() {
    if (!this.popoutHandle?.isOpen() || !this.popoutVideoEl) {
      return;
    }

    const stream = (this.remoteVideo?.nativeElement?.srcObject as MediaStream | null) ?? null;
    if (this.popoutVideoEl.srcObject !== stream) {
      this.popoutVideoEl.srcObject = stream;
    }
    if (stream) {
      this.playRemoteMedia(this.popoutVideoEl, this.isRemoteMuted());
    }
    this.syncPopoutState();
  }

  private syncPopoutState() {
    if (!this.popoutHandle?.isOpen()) {
      return;
    }

    const doc = this.popoutHandle.document;
    const state = this.connectionState();
    const badgeText = this.statusBadgeLabel() || 'STATUS';
    const hasCall = Boolean(this.activeCallIdSignal()) || state !== 'idle';
    const showStandby = !this.hasVideoTrack();
    const callerLabel = this.callerDisplayLabel();
    const callback =
      state === 'failed' || state === 'ended' ? this.callbackNumber() : '';
    const allowReconnect = this.canAttemptReconnect();

    if (
      this.popoutLiveOverlayEl &&
      this.popoutLiveBadgeEl &&
      this.popoutLiveDotEl &&
      this.popoutLiveBadgeTextEl &&
      this.popoutCallerLabelEl
    ) {
      this.popoutLiveOverlayEl.style.display = hasCall ? 'inline-flex' : 'none';
      this.popoutLiveDotEl.style.display = state === 'live' ? '' : 'none';
      if (this.popoutLiveBadgeTextEl.textContent !== badgeText) {
        this.popoutLiveBadgeTextEl.textContent = badgeText;
      }
      if (this.popoutLiveBadgeEl.getAttribute('data-state') !== state) {
        this.popoutLiveBadgeEl.setAttribute('data-state', state);
      }
      if (this.popoutCallerLabelEl.textContent !== callerLabel) {
        this.popoutCallerLabelEl.textContent = callerLabel;
        this.popoutCallerLabelEl.title = callerLabel;
      }
      if (this.popoutHeadingEl) {
        this.popoutHeadingEl.classList.toggle('sr-only', hasCall);
      }
    }

    if (this.popoutMediaGroupEl) {
      this.popoutMediaGroupEl.style.display = hasCall ? 'inline-flex' : 'none';
    }

    this.syncPopoutIncoming();
    this.syncPopoutVideoTransform();

    if (this.popoutStandbyEl) {
      this.popoutStandbyEl.style.display = showStandby ? 'flex' : 'none';
      if (this.popoutStandbyIconEl) {
        const iconName: PopoutIconName =
          state === 'degraded'
            ? 'hearing'
            : state === 'failed' || state === 'ended'
              ? 'videocam_off'
              : 'videocam';
        if (this.lastStandbyIcon !== iconName) {
          this.lastStandbyIcon = iconName;
          this.popoutStandbyIconEl.replaceChildren(createPopoutIcon(doc, iconName));
        }
      }
      if (this.popoutStandbyTitleEl) {
        const nextTitle = this.standbyTitleText(state);
        if (this.popoutStandbyTitleEl.textContent !== nextTitle) {
          this.popoutStandbyTitleEl.textContent = nextTitle;
        }
      }
      if (this.popoutStandbySubEl) {
        const nextSub =
          this.connectionMessage() ??
          'Sobald der Ersthelfer streamt, erscheint das Bild automatisch hier.';
        if (this.popoutStandbySubEl.textContent !== nextSub) {
          this.popoutStandbySubEl.textContent = nextSub;
        }
      }
      if (this.popoutStandbyActionsEl) {
        const showActions = showStandby && (allowReconnect || Boolean(callback));
        const sig = showActions ? `${allowReconnect}:${callback}` : 'none';
        if (sig !== this.lastStandbyActionsSig) {
          this.lastStandbyActionsSig = sig;
          if (showActions) {
            this.renderRecoveryButtons(doc, this.popoutStandbyActionsEl, allowReconnect, callback);
          } else {
            this.popoutStandbyActionsEl.replaceChildren();
          }
        }
        this.popoutStandbyActionsEl.style.display = showActions ? 'flex' : 'none';
      }
    }

    if (this.popoutSpeakerBtnEl) {
      const muted = this.isRemoteMuted();
      const speakerIcon: PopoutIconName = muted ? 'volume_off' : 'volume_up';
      const speakerLabel = this.remoteAudioBlocked()
        ? 'Ersthelfer-Ton aktivieren (Autoplay blockiert)'
        : muted
          ? 'Ersthelfer-Ton einschalten'
          : 'Ersthelfer-Ton stummschalten';
      this.popoutSpeakerBtnEl.classList.toggle('is-muted', muted);
      this.popoutSpeakerBtnEl.setAttribute('aria-pressed', String(muted));
      this.popoutSpeakerBtnEl.setAttribute('aria-label', speakerLabel);
      this.popoutSpeakerBtnEl.title = `${speakerLabel} (T)`;
      if (this.popoutSpeakerBtnEl.dataset['icon'] !== speakerIcon) {
        this.popoutSpeakerBtnEl.dataset['icon'] = speakerIcon;
        this.popoutSpeakerBtnEl.replaceChildren(createPopoutIcon(doc, speakerIcon));
      }
    }

    if (this.popoutMicBtnEl) {
      const micAvailable = this.hasLocalMic();
      const micMuted = this.isMicMuted();
      const micIcon: PopoutIconName = !micAvailable || micMuted ? 'mic_off' : 'mic';
      const micLabel = !micAvailable
        ? 'Kein Mikrofon erkannt – klicken zum erneuten Prüfen'
        : micMuted
          ? 'Eigenes Mikrofon aktivieren'
          : 'Eigenes Mikrofon stummschalten';
      this.popoutMicBtnEl.disabled = false;
      this.popoutMicBtnEl.classList.toggle('is-warning', !micAvailable);
      this.popoutMicBtnEl.classList.toggle('is-muted', micAvailable && micMuted);
      if (micAvailable) {
        this.popoutMicBtnEl.setAttribute('aria-pressed', String(micMuted));
      } else {
        this.popoutMicBtnEl.removeAttribute('aria-pressed');
      }
      this.popoutMicBtnEl.setAttribute('aria-label', micLabel);
      this.popoutMicBtnEl.title = `${micLabel} (M)`;
      if (this.popoutMicBtnEl.dataset['icon'] !== micIcon) {
        this.popoutMicBtnEl.dataset['icon'] = micIcon;
        this.popoutMicBtnEl.replaceChildren(createPopoutIcon(doc, micIcon));
      }
    }

    if (this.popoutAudioUnlockBannerEl) {
      this.popoutAudioUnlockBannerEl.style.display = this.remoteAudioBlocked() ? 'flex' : 'none';
    }

    if (
      this.popoutConnectionAlertEl &&
      this.popoutConnectionAlertTextEl &&
      this.popoutConnectionAlertActionsEl
    ) {
      const connMsg = this.connectionMessage();
      const showConnAlert =
        !showStandby && state !== 'idle' && state !== 'live' && Boolean(connMsg);
      if (showConnAlert && connMsg) {
        this.popoutConnectionAlertEl.style.display = 'flex';
        const nextRole =
          state === 'connecting' || state === 'degraded' ? 'status' : 'alert';
        const nextTone =
          state === 'connecting'
            ? 'info'
            : state === 'degraded'
              ? 'warning'
              : 'danger';
        if (this.popoutConnectionAlertEl.getAttribute('role') !== nextRole) {
          this.popoutConnectionAlertEl.setAttribute('role', nextRole);
        }
        if (this.popoutConnectionAlertEl.getAttribute('data-tone') !== nextTone) {
          this.popoutConnectionAlertEl.setAttribute('data-tone', nextTone);
        }
        if (this.popoutConnectionAlertTextEl.textContent !== connMsg) {
          this.popoutConnectionAlertTextEl.textContent = connMsg;
        }
        const actionsSig = `${allowReconnect}:${callback}`;
        if (actionsSig !== this.lastConnAlertActionsSig) {
          this.lastConnAlertActionsSig = actionsSig;
          this.renderRecoveryButtons(
            doc,
            this.popoutConnectionAlertActionsEl,
            allowReconnect,
            callback,
          );
        }
        this.popoutConnectionAlertActionsEl.style.display =
          allowReconnect || callback ? 'inline-flex' : 'none';
      } else {
        this.popoutConnectionAlertEl.style.display = 'none';
      }
    }

    if (this.popoutMicAlertEl && this.popoutMicAlertTextEl && this.popoutMicAlertActionsEl) {
      const micMsg = this.micError();
      const showMicAlert = Boolean(micMsg) && state !== 'idle';
      if (showMicAlert && micMsg) {
        this.popoutMicAlertEl.style.display = 'flex';
        if (this.popoutMicAlertTextEl.textContent !== micMsg) {
          this.popoutMicAlertTextEl.textContent = micMsg;
        }
        if (this.lastMicAlertSig !== 'retry') {
          this.lastMicAlertSig = 'retry';
          const retryBtn = doc.createElement('button');
          retryBtn.type = 'button';
          retryBtn.className = 'popout-alert-btn';
          const retryLabel = doc.createElement('span');
          retryLabel.textContent = 'Erneut prüfen';
          retryBtn.append(createPopoutIcon(doc, 'refresh'), retryLabel);
          retryBtn.addEventListener('click', () => {
            void this.retryMicrophone();
          });
          this.popoutMicAlertActionsEl.replaceChildren(retryBtn);
        }
      } else {
        this.popoutMicAlertEl.style.display = 'none';
      }
    }
  }

  endCall(navigate = true) {
    if (this.activeCallId) {
      this.signaling.emit('call-end', { to: this.activeCallId, from: this.myId });
    }
    this.closeConnection('idle', null);

    if (navigate) {
      this.router.navigate(['/dashboard']);
    }
  }

  private closeConnection(
    finalState: WebRtcConnectionState = 'idle',
    message: string | null = null,
  ) {
    if (this.pc) {
      this.pc.oniceconnectionstatechange = null;
      this.pc.onconnectionstatechange = null;
      this.pc.ontrack = null;
      this.pc.onicecandidate = null;
      this.pc.close();
      this.pc = undefined;
    }
    if (this.localStream) {
      this.localStream.getTracks().forEach((t) => t.stop());
      this.localStream = undefined;
    }

    const videoEl = this.remoteVideo?.nativeElement;
    if (videoEl) {
      const remoteStream = videoEl.srcObject as MediaStream | null;
      if (remoteStream && typeof remoteStream.getTracks === 'function') {
        remoteStream.getTracks().forEach((track) => {
          track.onmute = null;
          track.onunmute = null;
          track.onended = null;
          track.stop();
        });
      }
      videoEl.pause();
      videoEl.srcObject = null;
    }

    if (this.popoutVideoEl) {
      this.popoutVideoEl.pause();
      this.popoutVideoEl.srcObject = null;
    }

    this.hasVideoTrack.set(false);
    this.hasAudioTrack.set(false);
    this.remoteAudioBlocked.set(false);
    this.hasLocalMic.set(false);
    this.micError.set(null);
    this.isMicMuted.set(false);

    this.incomingFrom = null;
    this.pendingOffer = null;
    this.activeCallId = null;
    this.callContext.setActiveCallId(null);
    this.iceCandidateQueue = [];
    this.isRemoteDescriptionSet = false;
    this.streamAspectRatio.set(null);
    this.naturalOrientation = 'portrait';

    this.connectionState.set(finalState);
    this.connectionMessage.set(message);

    if (finalState === 'idle') {
      this.videoRotation.set(0);
      this.syncEffectiveOrientation(false);
      this.closeVideoPopout(false);
    } else {
      this.syncEffectiveOrientation(false);
      this.syncPopoutState();
    }
    this.callContext.clearEarlyCandidates();
  }

  private startAcceptedOffer(offer: { from: string; sdp: any }) {
    if (this.activeCallId) return;
    this.activeCallId = offer.from;
    this.lastCallerId.set(offer.from);
    this.callContext.setActiveCallId(offer.from);
    this.connectionState.set('connecting');
    this.connectionMessage.set('Verbinde mit Ersthelfer…');
    this.remoteAudioBlocked.set(false);
    this.syncPopoutStream();
    this.callContext.clearPendingOffer();
    this.callContext.clearAcceptedFlag();
    this.processOffer(offer.from, offer.sdp).catch((err) => console.error(err));
  }
}
