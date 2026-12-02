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
  videoFitMode: 'cover' | 'contain' = 'contain';
  readonly streamAspectRatio = signal<number | null>(null);
  readonly orientationMode = signal<'portrait' | 'landscape'>('portrait');
  readonly orientationChange = output<'portrait' | 'landscape'>();
  readonly isFullscreen = signal<boolean>(false);
  readonly isFallbackFullscreen = signal<boolean>(false);
  private manualOrientationOverride = false;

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
    if (document.fullscreenElement && document.fullscreenElement === this.videoWrapper?.nativeElement) {
      document.exitFullscreen().catch(() => {});
    }
    this.isFallbackFullscreen.set(false);
    this.isFullscreen.set(false);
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

      const turnCredentials = await firstValueFrom(
        this.http.get<TurnCredentialsResponse>(`${environment.apiUrl}/turn/credentials`),
      );

      console.log('🌐 [WebRTC] Erstelle PeerConnection...');
      this.pc = new RTCPeerConnection({
        iceServers: [{ urls: 'stun:stun.l.google.com:19302' }, ...turnCredentials.iceServers],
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
        }
      }
    }
  }

  toggleOrientation() {
    this.manualOrientationOverride = true;
    const next: 'portrait' | 'landscape' = this.orientationMode() === 'portrait' ? 'landscape' : 'portrait';
    this.orientationMode.set(next);
    this.orientationChange.emit(next);
  }

  toggleVideoFitMode() {
    this.videoFitMode = this.videoFitMode === 'cover' ? 'contain' : 'cover';
  }

  @HostListener('document:fullscreenchange')
  @HostListener('document:webkitfullscreenchange')
  onFullscreenChange() {
    const el = this.videoWrapper?.nativeElement;
    const fsEl =
      document.fullscreenElement ??
      (document as Document & { webkitFullscreenElement?: Element | null }).webkitFullscreenElement ??
      null;
    const active = !!el && fsEl === el;
    this.isFullscreen.set(active || this.isFallbackFullscreen());
  }

  @HostListener('document:keydown.escape')
  onEscapeKey() {
    if (this.isFallbackFullscreen()) {
      this.isFallbackFullscreen.set(false);
      this.isFullscreen.set(false);
    }
  }

  toggleVideoFullscreen() {
    const el = this.videoWrapper?.nativeElement;
    if (!el) return;

    if (this.isFullscreen()) {
      if (document.fullscreenElement) {
        document.exitFullscreen().catch(() => {});
      }
      this.isFallbackFullscreen.set(false);
      this.isFullscreen.set(false);
      return;
    }

    if (typeof el.requestFullscreen === 'function') {
      try {
        const req = el.requestFullscreen();
        if (req && typeof req.then === 'function') {
          this.isFullscreen.set(true);
          req.catch(() => {
            this.isFallbackFullscreen.set(true);
            this.isFullscreen.set(true);
          });
          return;
        }
      } catch {
        // Fallback below
      }
    }

    this.isFallbackFullscreen.set(true);
    this.isFullscreen.set(true);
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
    this.callContext.clearEarlyCandidates();
  }

  private startAcceptedOffer(offer: { from: string; sdp: any }) {
    if (this.activeCallId) return;
    this.activeCallId = offer.from;
    this.callContext.setActiveCallId(offer.from);
    this.callContext.clearPendingOffer();
    this.callContext.clearAcceptedFlag();
    this.processOffer(offer.from, offer.sdp).catch((err) => console.error(err));
  }
}
