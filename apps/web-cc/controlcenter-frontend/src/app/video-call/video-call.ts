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
} from '@angular/core';
import { CommonModule } from '@angular/common';
import { MatButton } from '@angular/material/button';
import { MatIcon } from '@angular/material/icon';
import { SignalingService } from '../services/signaling.service';
import { environment } from '../../environments/environment';
import { CallContextService } from '../services/call-context.service';
import { Router } from '@angular/router';
import { Subscription } from 'rxjs';
import { HttpClient } from '@angular/common/http';
import { firstValueFrom } from 'rxjs';

interface TurnCredentialsResponse {
  iceServers: RTCIceServer[];
}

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

  incomingFrom: string | null = null;
  activeCallId: string | null = null;
  pendingOffer: any = null;
  readonly streamAspectRatio = signal<number | null>(null);
  readonly orientationMode = signal<'portrait' | 'landscape'>('portrait');
  readonly orientationChange = output<'portrait' | 'landscape'>();
  readonly popoutChange = output<boolean>();
  readonly isPoppedOut = signal<boolean>(false);
  readonly popoutBlocked = signal<boolean>(false);
  private manualOrientationOverride = false;
  private popoutWindow: Window | null = null;
  private popoutVideoEl: HTMLVideoElement | null = null;
  private popoutStandbyEl: HTMLElement | null = null;
  private popoutStandbyTitleEl: HTMLElement | null = null;
  private popoutLiveOverlayEl: HTMLElement | null = null;
  private popoutCallerLabelEl: HTMLElement | null = null;
  private popoutPortraitBtnEl: HTMLButtonElement | null = null;
  private popoutLandscapeBtnEl: HTMLButtonElement | null = null;
  private popoutClosePollTimer?: ReturnType<typeof setInterval>;
  private popoutBlockedTimer?: ReturnType<typeof setTimeout>;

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
        console.log('🧊 [WebRTC] ICE Candidate von Gegenseite erfolgreich verarbeitet.');
      } catch (e) {
        console.warn('⚠️ [WebRTC] Fehler beim Hinzufügen des ICE Candidates:', e);
      }
    } else {
      console.log('⏳ [WebRTC] PC noch nicht bereit. Candidate in lokale Warteschlange gelegt.');
      this.iceCandidateQueue.push(p.candidate);
    }
  };
  private readonly onCallEnd = () => {
    console.log('🛑 [Signal] Gegenseite (Handy) hat den Anruf beendet.');
    this.closeConnection();
  };

  private signaling = inject(SignalingService);
  private callContext = inject(CallContextService);
  private router = inject(Router);
  private http = inject(HttpClient);

  ngOnInit() {
    if (this.PREVIEW_MODE) {
      // TEMP: Zeige eigene Webcam als Platzhalter für das Styling
      this.activeCallId = 'VORSCHAU – Echtzeit-Stream';
      navigator.mediaDevices
        .getUserMedia({ video: true, audio: false })
        .then((stream) => {
          setTimeout(() => {
            if (this.remoteVideo?.nativeElement) {
              this.remoteVideo.nativeElement.srcObject = stream;
              this.remoteVideo.nativeElement.play().catch(() => {});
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
        console.log('📡 [Signal] Neues Angebot im Context Service gefunden von:', offer.from);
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
      console.log('✅ [CallContext] Anruf wurde extern via Service angenommen.');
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
    if (this.popoutBlockedTimer) {
      clearTimeout(this.popoutBlockedTimer);
      this.popoutBlockedTimer = undefined;
    }
    this.closeVideoPopout();
    this.closeConnection();
  }

  private initSignaling() {
    console.log('🔌 [Signal] Verbinde mit Signaling-Server:', this.serverUrl);
    this.signaling.connect(this.serverUrl, this.myId);

    this.signaling.on('ice-candidate', this.onIceCandidate);
    this.signaling.on('call-end', this.onCallEnd);
  }

  async acceptCall() {
    console.log('📞 [UI] "Annehmen" geklickt für Anrufer:', this.incomingFrom);
    if (this.incomingFrom && this.pendingOffer) {
      const callerId = this.incomingFrom;
      const offer = this.pendingOffer;

      this.activeCallId = callerId;
      this.callContext.setActiveCallId(callerId);
      this.syncPopoutStream();
      this.incomingFrom = null;
      this.pendingOffer = null;
      this.callContext.clearPendingOffer();

      await this.processOffer(callerId, offer);
    }
  }

  async processOffer(from: string, sdp: any) {
    try {
      if (navigator.mediaDevices?.getUserMedia) {
        try {
          console.log('🎙️ [Media] Fordere Audio-Mikrofon an...');
          this.localStream = await navigator.mediaDevices.getUserMedia({
            video: false,
            audio: true,
          });
          console.log('✅ [Media] Mikrofon-Stream erfolgreich initialisiert.');
        } catch (err) {
          console.warn('⚠️ [Media] Mikrofon nicht verfügbar; empfange den Stream nur.', err);
        }
      } else {
        console.warn('⚠️ [Media] Unsicherer Seitenkontext; empfange den Stream ohne Mikrofon.');
      }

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

      console.log('🌐 [WebRTC] Erstelle PeerConnection...');
      this.pc = new RTCPeerConnection({
        iceServers: [{ urls: 'stun:stun.l.google.com:19302' }, ...turnIceServers],
      });

      this.pc.oniceconnectionstatechange = () => {
        console.log(
          `📡 [WebRTC Status] ICE Connection State geändert auf: ${this.pc?.iceConnectionState}`,
        );
      };

      this.localStream?.getTracks().forEach((t) => {
        console.log(`📤 [WebRTC] Sende eigenen Track an Handy: ${t.kind}`);
        this.pc!.addTrack(t, this.localStream!);
      });

      this.pc.ontrack = (ev) => {
        console.log(`📥 [WebRTC] Stream-Track vom Handy empfangen! Typ: ${ev.track.kind}`);

        if (this.remoteVideo) {
          if (ev.streams && ev.streams[0]) {
            console.log('📺 [WebRTC] Binde eingehenden Stream an <video #remoteVideo>');
            this.remoteVideo.nativeElement.srcObject = ev.streams[0];
          } else {
            console.log('📺 [WebRTC] Fallback: Track manuell an MediaStream binden.');
            let stream = this.remoteVideo.nativeElement.srcObject as MediaStream;
            if (!stream) {
              stream = new MediaStream();
              this.remoteVideo.nativeElement.srcObject = stream;
            }
            stream.addTrack(ev.track);
          }

          this.syncPopoutStream();

          setTimeout(() => {
            this.remoteVideo.nativeElement.play().catch((err) => {
              console.warn(
                '⚠️ [Browser] Autoplay wurde blockiert. Prüfe, ob "muted" im HTML steht:',
                err,
              );
            });
          }, 150);
        } else {
          console.error('❌ [UI] Das #remoteVideo Element existiert nicht im DOM!');
        }
      };

      this.pc.onicecandidate = (ev) => {
        if (ev.candidate) {
          console.log('🧊 [WebRTC] Generiere lokalen ICE Candidate -> sende an Handy.');
          this.signaling.emit('ice-candidate', {
            to: from,
            from: this.myId,
            candidate: ev.candidate,
          });
        }
      };

      console.log('🤝 [WebRTC] Setze Remote-Description (SDP-Offer vom Handy)...');
      await this.pc.setRemoteDescription(new RTCSessionDescription(sdp));
      const localMediaKinds = new Set(
        this.localStream?.getTracks().map((track) => track.kind) ?? [],
      );
      this.pc.getTransceivers().forEach((transceiver) => {
        transceiver.direction = localMediaKinds.has(transceiver.receiver.track.kind)
          ? 'sendrecv'
          : 'recvonly';
      });

      // PC ist jetzt bereit für alle Candidates!
      this.isRemoteDescriptionSet = true;

      // 1. Lokale Queue abarbeiten (falls während des Starts noch was reinkam)
      while (this.iceCandidateQueue.length > 0) {
        const cand = this.iceCandidateQueue.shift();
        await this.pc!.addIceCandidate(new RTCIceCandidate(cand));
        console.log('🧊 [WebRTC] Candidate aus lokaler Warteschlange erfolgreich nachgeholt!');
      }

      // 2. Globale Queue abarbeiten (die lebenswichtigen ganz frühen Candidates)
      const earlyCands = this.callContext.getEarlyCandidates();
      if (earlyCands.length > 0) {
        console.log(`🧺 [WebRTC] Verarbeite ${earlyCands.length} global abgefangene Candidates...`);
        for (const cand of earlyCands) {
          await this.pc!.addIceCandidate(new RTCIceCandidate(cand));
        }
        console.log('🧊 [WebRTC] Alle globalen Candidates erfolgreich nachgeholt!');
        this.callContext.clearEarlyCandidates();
      }

      console.log('🤝 [WebRTC] Erstelle SDP-Answer...');
      const answer = await this.pc.createAnswer();
      await this.pc.setLocalDescription(answer);

      console.log('🚀 [Signal] Sende Antwort (SDP-Answer) zurück an das Handy.');
      this.signaling.emit('call-answer', {
        to: from,
        from: this.myId,
        sdp: this.pc.localDescription,
      });
    } catch (err) {
      console.error('❌ [WebRTC] Fehler während des Verbindungsaufbaus:', err);
      this.signaling.emit('call-end', {
        to: from,
        from: this.myId,
        reason: 'media-setup-failed',
      });
      this.closeConnection();
    }
  }

  rejectCall() {
    console.log('🚫 [UI] Anruf abgelehnt.');
    if (this.incomingFrom) {
      this.signaling.emit('call-end', { to: this.incomingFrom, from: this.myId });
    }
    this.callContext.clearPendingOffer();
    this.closeConnection();
  }

  onVideoMetadata() {
    const video = this.remoteVideo?.nativeElement;
    if (!video) return;
    const w = video.videoWidth;
    const h = video.videoHeight;
    if (w > 0 && h > 0) {
      this.streamAspectRatio.set(w / h);
      if (!this.manualOrientationOverride) {
        const detected: 'portrait' | 'landscape' = w > h ? 'landscape' : 'portrait';
        if (detected !== this.orientationMode()) {
          this.orientationMode.set(detected);
          this.orientationChange.emit(detected);
          this.syncPopoutOrientation(false);
        }
      }
    }
  }

  toggleOrientation() {
    const next: 'portrait' | 'landscape' = this.orientationMode() === 'portrait' ? 'landscape' : 'portrait';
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

  toggleVideoPopout() {
    if (this.isPoppedOut()) {
      this.closeVideoPopout();
    } else {
      this.openVideoPopout();
    }
  }

  openVideoPopout() {
    if (this.popoutWindow && !this.popoutWindow.closed) {
      this.popoutWindow.focus();
      this.isPoppedOut.set(true);
      this.syncPopoutStream();
      return;
    }

    const isLandscape = this.orientationMode() === 'landscape';
    const width = isLandscape ? 960 : 460;
    const height = isLandscape ? 560 : 800;
    const features =
      `popup=yes,resizable=yes,scrollbars=no,menubar=no,toolbar=no,location=no,status=no,width=${width},height=${height}`;

    const popup = window.open('', 'rg-live-video-popout', features);
    if (!popup) {
      this.popoutBlocked.set(true);
      if (this.popoutBlockedTimer) {
        clearTimeout(this.popoutBlockedTimer);
      }
      this.popoutBlockedTimer = setTimeout(() => {
        this.popoutBlocked.set(false);
        this.popoutBlockedTimer = undefined;
      }, 5000);
      return;
    }

    this.popoutBlocked.set(false);
    this.popoutWindow = popup;
    this.buildPopoutDocument(popup);
    if (!this.isPoppedOut()) {
      this.isPoppedOut.set(true);
      this.popoutChange.emit(true);
    }
    this.syncPopoutStream();
    popup.focus();

    popup.addEventListener('beforeunload', () => this.handlePopoutClosed());
    popup.addEventListener('pagehide', () => this.handlePopoutClosed());

    if (this.popoutClosePollTimer) {
      clearInterval(this.popoutClosePollTimer);
    }
    this.popoutClosePollTimer = setInterval(() => {
      if (!this.popoutWindow || this.popoutWindow.closed) {
        this.handlePopoutClosed();
      }
    }, 500);
  }

  focusVideoPopout() {
    if (this.popoutWindow && !this.popoutWindow.closed) {
      this.popoutWindow.focus();
    } else {
      this.handlePopoutClosed();
    }
  }

  closeVideoPopout() {
    if (this.popoutClosePollTimer) {
      clearInterval(this.popoutClosePollTimer);
      this.popoutClosePollTimer = undefined;
    }
    if (this.popoutWindow && !this.popoutWindow.closed) {
      this.popoutWindow.close();
    }
    this.handlePopoutClosed();
  }

  private handlePopoutClosed() {
    if (this.popoutClosePollTimer) {
      clearInterval(this.popoutClosePollTimer);
      this.popoutClosePollTimer = undefined;
    }
    this.popoutWindow = null;
    this.popoutVideoEl = null;
    this.popoutStandbyEl = null;
    this.popoutStandbyTitleEl = null;
    this.popoutLiveOverlayEl = null;
    this.popoutCallerLabelEl = null;
    this.popoutPortraitBtnEl = null;
    this.popoutLandscapeBtnEl = null;
    if (this.isPoppedOut()) {
      this.isPoppedOut.set(false);
      this.popoutChange.emit(false);
      const video = this.remoteVideo?.nativeElement;
      if (video?.srcObject) {
        video.play().catch(() => {});
      }
    }
  }

  private buildPopoutDocument(popup: Window) {
    const doc = popup.document;
    doc.title = 'RescueGuide+ – Live-Video';
    doc.head.replaceChildren();
    doc.body.replaceChildren();

    const style = doc.createElement('style');
    style.textContent = `
      *, *::before, *::after { box-sizing: border-box; }
      html, body {
        margin: 0;
        padding: 0;
        width: 100%;
        height: 100%;
        background: #0f172a;
        color: #f8fafc;
        font-family: Roboto, "Segoe UI", system-ui, sans-serif;
        overflow: hidden;
      }
      body {
        display: flex;
        flex-direction: column;
        height: 100dvh;
      }
      .popout-topbar {
        flex-shrink: 0;
        height: 42px;
        padding: 0 12px;
        background: #131c2e;
        border-bottom: 1px solid rgba(255, 255, 255, 0.12);
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 12px;
      }
      .popout-title-group {
        display: flex;
        align-items: center;
        gap: 8px;
        min-width: 0;
      }
      .popout-heading {
        font-size: 0.84rem;
        font-weight: 700;
        color: #e2e8f0;
        white-space: nowrap;
      }
      .popout-live {
        display: flex;
        align-items: center;
        gap: 8px;
        min-width: 0;
      }
      .popout-live-badge {
        display: inline-flex;
        align-items: center;
        background: #dc2626;
        color: #ffffff;
        font-size: 0.72rem;
        font-weight: 800;
        letter-spacing: 0.08em;
        padding: 3px 8px;
        border-radius: 4px;
        flex-shrink: 0;
      }
      .popout-caller {
        color: #cbd5e1;
        font-size: 0.78rem;
        font-weight: 600;
        overflow: hidden;
        text-overflow: ellipsis;
        white-space: nowrap;
      }
      .popout-controls {
        display: flex;
        align-items: center;
        gap: 8px;
        flex-shrink: 0;
      }
      .popout-orient-segment {
        display: inline-flex;
        align-items: center;
        padding: 2px;
        border-radius: 6px;
        background: rgba(255, 255, 255, 0.06);
        border: 1px solid rgba(255, 255, 255, 0.14);
        gap: 2px;
      }
      .popout-seg-btn,
      .popout-return-btn {
        appearance: none;
        border: 1px solid transparent;
        background: transparent;
        color: #cbd5e1;
        font-family: inherit;
        font-size: 0.76rem;
        font-weight: 600;
        min-height: 28px;
        padding: 4px 10px;
        border-radius: 4px;
        cursor: pointer;
        transition: background-color 150ms ease-out, color 150ms ease-out, border-color 150ms ease-out;
      }
      .popout-seg-btn:hover {
        color: #ffffff;
        background: rgba(255, 255, 255, 0.08);
      }
      .popout-seg-btn.active {
        background: #2353a1;
        color: #ffffff;
        border-color: rgba(255, 255, 255, 0.25);
      }
      .popout-return-btn {
        border-color: rgba(255, 255, 255, 0.2);
        background: rgba(255, 255, 255, 0.06);
        color: #f8fafc;
      }
      .popout-return-btn:hover {
        background: rgba(255, 255, 255, 0.94);
        color: #0f172a;
      }
      .popout-seg-btn:focus-visible,
      .popout-return-btn:focus-visible {
        outline: 2px solid #ffffff;
        outline-offset: 1px;
      }
      .popout-stage {
        flex: 1;
        min-height: 0;
        width: 100%;
        position: relative;
        display: flex;
        align-items: center;
        justify-content: center;
        background: #0f172a;
      }
      .popout-video {
        width: 100%;
        height: 100%;
        object-fit: contain;
        background: #0f172a;
        display: block;
      }
      .popout-standby {
        position: absolute;
        inset: 0;
        display: flex;
        flex-direction: column;
        align-items: center;
        justify-content: center;
        gap: 8px;
        color: #cbd5e1;
        text-align: center;
        padding: 24px;
        pointer-events: none;
      }
      .popout-standby strong {
        font-size: 0.92rem;
        color: #f8fafc;
      }
      .popout-standby span {
        font-size: 0.8rem;
        color: #94a3b8;
      }
      @media (prefers-reduced-motion: reduce) {
        .popout-seg-btn,
        .popout-return-btn {
          transition: none;
        }
      }
    `;
    doc.head.appendChild(style);

    const topbar = doc.createElement('header');
    topbar.className = 'popout-topbar';

    const titleGroup = doc.createElement('div');
    titleGroup.className = 'popout-title-group';

    const heading = doc.createElement('span');
    heading.className = 'popout-heading';
    heading.textContent = 'Live-Video';

    const liveOverlay = doc.createElement('div');
    liveOverlay.className = 'popout-live';
    const liveBadge = doc.createElement('span');
    liveBadge.className = 'popout-live-badge';
    liveBadge.textContent = 'LIVE';
    const callerLabel = doc.createElement('span');
    callerLabel.className = 'popout-caller';
    liveOverlay.append(liveBadge, callerLabel);
    titleGroup.append(heading, liveOverlay);

    const controls = doc.createElement('div');
    controls.className = 'popout-controls';

    const orientSegment = doc.createElement('div');
    orientSegment.className = 'popout-orient-segment';
    orientSegment.setAttribute('role', 'group');
    orientSegment.setAttribute('aria-label', 'Video-Ausrichtung');

    const portraitBtn = doc.createElement('button');
    portraitBtn.type = 'button';
    portraitBtn.className = 'popout-seg-btn popout-orient-portrait';
    portraitBtn.textContent = 'Hoch';
    portraitBtn.title = 'Hochformat anzeigen';
    portraitBtn.addEventListener('click', () => this.setOrientation('portrait', true));

    const landscapeBtn = doc.createElement('button');
    landscapeBtn.type = 'button';
    landscapeBtn.className = 'popout-seg-btn popout-orient-landscape';
    landscapeBtn.textContent = 'Quer';
    landscapeBtn.title = 'Querformat anzeigen';
    landscapeBtn.addEventListener('click', () => this.setOrientation('landscape', true));

    orientSegment.append(portraitBtn, landscapeBtn);

    const returnBtn = doc.createElement('button');
    returnBtn.type = 'button';
    returnBtn.className = 'popout-return-btn';
    returnBtn.textContent = 'Zurück ins Hauptfenster';
    returnBtn.addEventListener('click', () => this.closeVideoPopout());

    controls.append(orientSegment, returnBtn);
    topbar.append(titleGroup, controls);

    const stage = doc.createElement('div');
    stage.className = 'popout-stage';

    const video = doc.createElement('video');
    video.className = 'popout-video';
    video.autoplay = true;
    video.playsInline = true;
    video.muted = true;

    const standby = doc.createElement('div');
    standby.className = 'popout-standby';
    const standbyTitle = doc.createElement('strong');
    standbyTitle.textContent = 'Warte auf Video-Feed';
    const standbySub = doc.createElement('span');
    standbySub.textContent = 'Sobald der Ersthelfer streamt, erscheint das Bild automatisch hier.';
    standby.append(standbyTitle, standbySub);

    stage.append(video, standby);
    doc.body.append(topbar, stage);

    this.popoutVideoEl = video;
    this.popoutStandbyEl = standby;
    this.popoutStandbyTitleEl = heading;
    this.popoutLiveOverlayEl = liveOverlay;
    this.popoutCallerLabelEl = callerLabel;
    this.popoutPortraitBtnEl = portraitBtn;
    this.popoutLandscapeBtnEl = landscapeBtn;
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
    if (resizePopup && this.popoutWindow && !this.popoutWindow.closed) {
      try {
        this.popoutWindow.resizeTo(isLandscape ? 960 : 460, isLandscape ? 560 : 800);
      } catch {
        // Ignore if browser restricts programmatic window resize
      }
    }
  }

  private syncPopoutStream() {
    if (!this.popoutWindow || this.popoutWindow.closed || !this.popoutVideoEl) {
      return;
    }

    const stream = this.remoteVideo?.nativeElement?.srcObject ?? null;
    if (this.popoutVideoEl.srcObject !== stream) {
      this.popoutVideoEl.srcObject = stream;
    }
    if (stream) {
      this.popoutVideoEl.play().catch(() => {});
    }
    if (this.popoutStandbyEl) {
      this.popoutStandbyEl.style.display = stream ? 'none' : 'flex';
    }
    if (this.popoutLiveOverlayEl && this.popoutCallerLabelEl) {
      const hasCall = !!this.activeCallId;
      this.popoutLiveOverlayEl.style.display = hasCall ? 'flex' : 'none';
      this.popoutCallerLabelEl.textContent = this.activeCallId ?? '';
      if (this.popoutStandbyTitleEl) {
        this.popoutStandbyTitleEl.style.display = hasCall ? 'none' : 'inline';
      }
    }
  }

  endCall(navigate = true) {
    console.log('🛑 [UI] Laufenden Einsatz manuell beendet.');
    if (this.activeCallId) {
      this.signaling.emit('call-end', { to: this.activeCallId, from: this.myId });
    }
    this.closeConnection();

    if (navigate) {
      this.router.navigate(['/dashboard']);
    }
  }

  private closeConnection() {
    console.log('🧹 [Cleanup] Schließe WebRTC-Verbindung und setze UI zurück...');
    if (this.pc) {
      this.pc.close();
      this.pc = undefined;
    }
    if (this.localStream) {
      this.localStream.getTracks().forEach((t) => t.stop());
      this.localStream = undefined;
    }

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
    this.closeVideoPopout();
    this.callContext.clearEarlyCandidates();
  }

  private startAcceptedOffer(offer: { from: string; sdp: any }) {
    if (this.activeCallId) return;
    this.activeCallId = offer.from;
    this.callContext.setActiveCallId(offer.from);
    this.syncPopoutStream();
    this.callContext.clearPendingOffer();
    this.callContext.clearAcceptedFlag();
    this.processOffer(offer.from, offer.sdp).catch((err) => console.error(err));
  }
}
