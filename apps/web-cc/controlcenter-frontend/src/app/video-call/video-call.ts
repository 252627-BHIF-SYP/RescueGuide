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

const POPOUT_VIDEO_CSS = `
  .popout-stage {
    background: var(--rg-surface-dark, #0f172a);
  }
  .popout-standby {
    background: var(--rg-surface-dark, #0f172a);
    color: #cbd5e1;
  }
  .popout-standby strong {
    color: #f8fafc;
  }
  .popout-standby span {
    color: #94a3b8;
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
  }
  .popout-audio-unlock-btn {
    position: absolute;
    bottom: 16px;
    left: 50%;
    transform: translateX(-50%);
    z-index: 14;
    background: var(--rg-primary, #2353a1);
    border-color: var(--rg-primary, #2353a1);
    color: #ffffff;
    box-shadow: 0 6px 18px rgba(0, 0, 0, 0.45);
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
  readonly orientationChange = output<'portrait' | 'landscape'>();
  readonly popoutChange = output<boolean>();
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

  private manualOrientationOverride = false;
  private popoutHandle: PopoutWindowHandle | null = null;
  private popoutVideoEl: HTMLVideoElement | null = null;
  private popoutStandbyEl: HTMLElement | null = null;
  private popoutStandbyTitleEl: HTMLElement | null = null;
  private popoutStandbySubEl: HTMLElement | null = null;
  private popoutLiveOverlayEl: HTMLElement | null = null;
  private popoutLiveBadgeEl: HTMLElement | null = null;
  private popoutCallerLabelEl: HTMLElement | null = null;
  private popoutPortraitBtnEl: HTMLButtonElement | null = null;
  private popoutLandscapeBtnEl: HTMLButtonElement | null = null;
  private popoutSpeakerBtnEl: HTMLButtonElement | null = null;
  private popoutMicBtnEl: HTMLButtonElement | null = null;
  private popoutAudioUnlockBtnEl: HTMLButtonElement | null = null;
  private popoutStatusAlertEl: HTMLElement | null = null;

  readonly effectiveAspectRatio = computed(() => {
    const ratio = this.streamAspectRatio();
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
      this.callerDisplayLabel();
      untracked(() => this.syncPopoutState());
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
    this.closeVideoPopout();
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
      if (!this.manualOrientationOverride) {
        const detected: 'portrait' | 'landscape' = w > h ? 'landscape' : 'portrait';
        if (detected !== this.orientationMode()) {
          this.orientationMode.set(detected);
          this.orientationChange.emit(detected);
          this.syncPopoutOrientation(false);
        }
      }
      this.evaluateConnectionState();
    }
  }

  toggleOrientation() {
    const next: 'portrait' | 'landscape' =
      this.orientationMode() === 'portrait' ? 'landscape' : 'portrait';
    this.setOrientation(next, true);
  }

  setOrientation(mode: 'portrait' | 'landscape', resizePopup = false) {
    this.manualOrientationOverride = true;
    if (this.orientationMode() !== mode) {
      this.orientationMode.set(mode);
      this.orientationChange.emit(mode);
    }
    this.syncPopoutOrientation(resizePopup);
  }

  @HostListener('window:beforeunload')
  onWindowBeforeUnload() {
    this.closeVideoPopout();
  }

  dismissPopoutBlocked() {
    this.popoutBlocked.set(false);
  }

  toggleVideoPopout() {
    if (this.isPoppedOut()) {
      this.closeVideoPopout();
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

    const handle = this.popoutService.openPopout({
      windowName: 'rg-live-video-popout',
      features,
      title: 'RescueGuide+ – Live-Video',
      headingText: 'Live-Video',
      extraCss: POPOUT_VIDEO_CSS,
      onClose: () => this.handlePopoutClosed(),
    });

    if (!handle) {
      this.popoutBlocked.set(true);
      return;
    }

    this.popoutBlocked.set(false);
    this.popoutHandle = handle;
    this.populatePopoutDocument(handle);
    if (!this.isPoppedOut()) {
      this.isPoppedOut.set(true);
      this.popoutChange.emit(true);
    }

    if (this.remoteVideo?.nativeElement) {
      this.remoteVideo.nativeElement.muted = true;
    }

    this.syncPopoutStream();
    this.syncPopoutState();
    handle.focus();
  }

  focusVideoPopout() {
    if (this.popoutHandle && this.popoutHandle.isOpen()) {
      this.popoutHandle.focus();
    } else {
      this.handlePopoutClosed();
    }
  }

  closeVideoPopout() {
    const handle = this.popoutHandle;
    if (handle) {
      handle.close();
    } else {
      this.handlePopoutClosed();
    }
  }

  private handlePopoutClosed() {
    this.popoutHandle = null;
    this.popoutVideoEl = null;
    this.popoutStandbyEl = null;
    this.popoutStandbyTitleEl = null;
    this.popoutStandbySubEl = null;
    this.popoutLiveOverlayEl = null;
    this.popoutLiveBadgeEl = null;
    this.popoutCallerLabelEl = null;
    this.popoutPortraitBtnEl = null;
    this.popoutLandscapeBtnEl = null;
    this.popoutSpeakerBtnEl = null;
    this.popoutMicBtnEl = null;
    this.popoutAudioUnlockBtnEl = null;
    this.popoutStatusAlertEl = null;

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
    const doc = handle.document;

    const liveOverlay = doc.createElement('div');
    liveOverlay.className = 'popout-identity-pill popout-live';
    const iconBubble = doc.createElement('div');
    iconBubble.className = 'popout-icon-bubble';
    iconBubble.appendChild(createPopoutIcon(doc, 'videocam'));
    const liveBadge = doc.createElement('span');
    liveBadge.className = 'popout-live-badge';
    const callerLabel = doc.createElement('span');
    callerLabel.className = 'popout-caller';
    liveOverlay.append(iconBubble, liveBadge, callerLabel);
    handle.titleGroupEl.appendChild(liveOverlay);

    const mediaGroup = doc.createElement('div');
    mediaGroup.className = 'popout-media-group';
    mediaGroup.setAttribute('role', 'group');
    mediaGroup.setAttribute('aria-label', 'Audio und Mikrofon');

    const speakerBtn = doc.createElement('button');
    speakerBtn.type = 'button';
    speakerBtn.className = 'popout-btn popout-icon-btn popout-speaker-btn';
    speakerBtn.addEventListener('click', () => this.toggleRemoteMute());

    const micBtn = doc.createElement('button');
    micBtn.type = 'button';
    micBtn.className = 'popout-btn popout-icon-btn popout-mic-btn';
    micBtn.addEventListener('click', () => this.toggleMicMute());

    mediaGroup.append(speakerBtn, micBtn);

    const orientSegment = doc.createElement('div');
    orientSegment.className = 'popout-orient-segment';
    orientSegment.setAttribute('role', 'group');
    orientSegment.setAttribute('aria-label', 'Video-Ausrichtung');

    const portraitBtn = doc.createElement('button');
    portraitBtn.type = 'button';
    portraitBtn.className = 'popout-seg-btn popout-orient-portrait';
    portraitBtn.title = 'Hochformat anzeigen';
    const portraitLabel = doc.createElement('span');
    portraitLabel.textContent = 'Hoch';
    portraitBtn.append(createPopoutIcon(doc, 'portrait'), portraitLabel);
    portraitBtn.addEventListener('click', () => this.setOrientation('portrait', true));

    const landscapeBtn = doc.createElement('button');
    landscapeBtn.type = 'button';
    landscapeBtn.className = 'popout-seg-btn popout-orient-landscape';
    landscapeBtn.title = 'Querformat anzeigen';
    const landscapeLabel = doc.createElement('span');
    landscapeLabel.textContent = 'Quer';
    landscapeBtn.append(createPopoutIcon(doc, 'landscape'), landscapeLabel);
    landscapeBtn.addEventListener('click', () => this.setOrientation('landscape', true));

    orientSegment.append(portraitBtn, landscapeBtn);

    const returnBtn = doc.createElement('button');
    returnBtn.type = 'button';
    returnBtn.className = 'popout-return-btn';
    returnBtn.title = 'Zurück ins Hauptfenster (Esc)';
    returnBtn.setAttribute('aria-label', 'Live-Video zurück ins Hauptfenster holen');
    const returnLabel = doc.createElement('span');
    returnLabel.textContent = 'Hauptfenster';
    returnBtn.append(createPopoutIcon(doc, 'close_fullscreen'), returnLabel);
    returnBtn.addEventListener('click', () => this.closeVideoPopout());

    handle.headerActionsEl.appendChild(returnBtn);
    handle.controlsEl.append(mediaGroup, orientSegment);

    const video = doc.createElement('video');
    video.className = 'popout-video';
    video.autoplay = true;
    video.playsInline = true;
    video.muted = this.isRemoteMuted();
    video.setAttribute('aria-label', 'Live-Video vom Ersthelfer');

    const standby = doc.createElement('div');
    standby.className = 'popout-standby';
    const standbyTitle = doc.createElement('strong');
    standbyTitle.textContent = 'Warte auf Video-Feed';
    const standbySub = doc.createElement('span');
    standbySub.textContent = 'Sobald der Ersthelfer streamt, erscheint das Bild automatisch hier.';
    standby.append(standbyTitle, standbySub);

    const audioUnlockBtn = doc.createElement('button');
    audioUnlockBtn.type = 'button';
    audioUnlockBtn.className = 'popout-btn popout-audio-unlock-btn';
    audioUnlockBtn.textContent = 'Ton aktivieren';
    audioUnlockBtn.style.display = 'none';
    audioUnlockBtn.addEventListener('click', () => this.enableRemoteAudio());

    const statusAlert = doc.createElement('div');
    statusAlert.className = 'popout-alert-bar';
    statusAlert.style.display = 'none';

    handle.stageEl.append(video, standby, audioUnlockBtn, statusAlert);

    this.popoutVideoEl = video;
    this.popoutStandbyEl = standby;
    this.popoutStandbyTitleEl = handle.headingEl;
    this.popoutStandbySubEl = standbySub;
    this.popoutLiveOverlayEl = liveOverlay;
    this.popoutLiveBadgeEl = liveBadge;
    this.popoutCallerLabelEl = callerLabel;
    this.popoutPortraitBtnEl = portraitBtn;
    this.popoutLandscapeBtnEl = landscapeBtn;
    this.popoutSpeakerBtnEl = speakerBtn;
    this.popoutMicBtnEl = micBtn;
    this.popoutAudioUnlockBtnEl = audioUnlockBtn;
    this.popoutStatusAlertEl = statusAlert;
    this.syncPopoutOrientation(false);
  }

  private syncPopoutOrientation(resizePopup = false) {
    const isLandscape = this.orientationMode() === 'landscape';
    if (this.popoutPortraitBtnEl) {
      this.popoutPortraitBtnEl.classList.toggle('active', !isLandscape);
      this.popoutPortraitBtnEl.setAttribute('aria-pressed', String(!isLandscape));
    }
    if (this.popoutLandscapeBtnEl) {
      this.popoutLandscapeBtnEl.classList.toggle('active', isLandscape);
      this.popoutLandscapeBtnEl.setAttribute('aria-pressed', String(isLandscape));
    }
    if (resizePopup && this.popoutHandle?.isOpen()) {
      try {
        this.popoutHandle.window.resizeTo(isLandscape ? 960 : 460, isLandscape ? 560 : 800);
      } catch {
        // Ignore if browser restricts programmatic window resize
      }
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
    const badgeText = this.statusBadgeLabel();
    const hasCall = Boolean(this.activeCallIdSignal()) || state !== 'idle';

    if (this.popoutLiveOverlayEl && this.popoutLiveBadgeEl && this.popoutCallerLabelEl) {
      this.popoutLiveOverlayEl.style.display = hasCall ? 'inline-flex' : 'none';
      this.popoutLiveBadgeEl.replaceChildren();
      if (state === 'live') {
        const dot = doc.createElement('span');
        dot.className = 'live-pulse-dot';
        dot.setAttribute('aria-hidden', 'true');
        this.popoutLiveBadgeEl.appendChild(dot);
      }
      const badgeTextEl = doc.createElement('span');
      badgeTextEl.textContent = badgeText || 'STATUS';
      this.popoutLiveBadgeEl.appendChild(badgeTextEl);
      this.popoutLiveBadgeEl.setAttribute('data-state', state);
      this.popoutCallerLabelEl.textContent = this.callerDisplayLabel();
      if (this.popoutStandbyTitleEl) {
        this.popoutStandbyTitleEl.classList.toggle('sr-only', hasCall);
      }
    }

    if (this.popoutStandbyEl) {
      const showStandby = !this.hasVideoTrack();
      this.popoutStandbyEl.style.display = showStandby ? 'flex' : 'none';
      if (this.popoutStandbySubEl) {
        this.popoutStandbySubEl.textContent =
          this.connectionMessage() ??
          'Sobald der Ersthelfer streamt, erscheint das Bild automatisch hier.';
      }
    }

    if (this.popoutSpeakerBtnEl) {
      const muted = this.isRemoteMuted();
      const speakerLabel = muted ? 'Ersthelfer-Ton einschalten' : 'Ersthelfer-Ton stummschalten';
      this.popoutSpeakerBtnEl.classList.toggle('is-muted', muted);
      this.popoutSpeakerBtnEl.setAttribute('aria-pressed', String(muted));
      this.popoutSpeakerBtnEl.setAttribute('aria-label', speakerLabel);
      this.popoutSpeakerBtnEl.title = speakerLabel;
      this.popoutSpeakerBtnEl.replaceChildren(
        createPopoutIcon(doc, muted ? 'volume_off' : 'volume_up'),
      );
    }

    if (this.popoutMicBtnEl) {
      const micAvailable = this.hasLocalMic();
      const micMuted = this.isMicMuted();
      const micLabel = !micAvailable
        ? 'Kein Mikrofon verfügbar'
        : micMuted
          ? 'Eigenes Mikrofon aktivieren'
          : 'Eigenes Mikrofon stummschalten';
      this.popoutMicBtnEl.disabled = !micAvailable;
      this.popoutMicBtnEl.classList.toggle('is-muted', !micAvailable || micMuted);
      this.popoutMicBtnEl.setAttribute('aria-pressed', String(micMuted));
      this.popoutMicBtnEl.setAttribute('aria-label', micLabel);
      this.popoutMicBtnEl.title = micLabel;
      this.popoutMicBtnEl.replaceChildren(
        createPopoutIcon(doc, !micAvailable || micMuted ? 'mic_off' : 'mic'),
      );
    }

    if (this.popoutAudioUnlockBtnEl) {
      this.popoutAudioUnlockBtnEl.style.display = this.remoteAudioBlocked() ? 'inline-flex' : 'none';
    }

    if (this.popoutStatusAlertEl) {
      const alertText = this.micError() || (state !== 'live' ? this.connectionMessage() : null);
      if (alertText && state !== 'idle') {
        this.popoutStatusAlertEl.style.display = 'flex';
        this.popoutStatusAlertEl.setAttribute(
          'role',
          state === 'failed' || state === 'ended' || state === 'reconnecting' || Boolean(this.micError())
            ? 'alert'
            : 'status',
        );
        this.popoutStatusAlertEl.setAttribute(
          'data-tone',
          state === 'connecting' ? 'info' : 'danger',
        );
        this.popoutStatusAlertEl.textContent = alertText;
      } else {
        this.popoutStatusAlertEl.style.display = 'none';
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
    this.manualOrientationOverride = false;
    if (this.orientationMode() !== 'portrait') {
      this.orientationMode.set('portrait');
      this.orientationChange.emit('portrait');
    }

    this.connectionState.set(finalState);
    this.connectionMessage.set(message);

    this.closeVideoPopout();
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
