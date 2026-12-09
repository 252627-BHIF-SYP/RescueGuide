import {
  Component,
  DestroyRef,
  OnInit,
  signal,
  inject,
  OnDestroy,
  computed,
  ViewChild,
  ElementRef,
  HostListener,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { Subscription, switchMap } from 'rxjs';
import { CommonModule } from '@angular/common';
import { Router } from '@angular/router';
import { MatIcon } from '@angular/material/icon';
import { CdkTrapFocus } from '@angular/cdk/a11y';
import { VideoCall, VideoDockStatus } from '../video-call/video-call';
import { EmergencyMap } from '../emergency-map/emergency-map';
import { EmergencyChecklist } from '../emergency-checklist/emergency-checklist';
import { PlanSelector } from '../plan-selector/plan-selector';
import { LocationService, Notruf } from '../services/location.service';
import { EmergencyProtocol, EmergencyService } from '../services/emergency.service';
import { PdfExportService } from '../services/pdf-export.service';
import { AuthService } from '../services/auth.service';
import { CallContextService } from '../services/call-context.service';
import { InstructionFlowService } from '../services/instruction-flow.service';
import { copyTextVerified, selectElementText } from '../utils/clipboard.util';
import { MAP_JITTER_THRESHOLD_METERS, haversineDistanceMeters } from '../utils/geo.util';
import {
  computeOriginVars,
  ORIGIN_CLOSE_DURATION_MS,
  resolveTriggerElement,
} from '../utils/dialog-origin.util';

@Component({
  selector: 'app-emergency-page',
  standalone: true,
  imports: [CommonModule, MatIcon, CdkTrapFocus, VideoCall, EmergencyMap, EmergencyChecklist, PlanSelector],
  templateUrl: './emergency-page.html',
  styleUrl: './emergency-page.scss',
})
export class EmergencyPage implements OnInit, OnDestroy {
  @ViewChild(VideoCall) videoCallComponent!: VideoCall;
  @ViewChild(EmergencyMap) emergencyMapComponent?: EmergencyMap;
  @ViewChild('mapToggleBtn') mapToggleBtn?: ElementRef<HTMLElement>;
  @ViewChild('endCallBtn', { read: ElementRef }) endCallBtn?: ElementRef<HTMLElement>;
  @ViewChild('shortcutsBtn') shortcutsBtn?: ElementRef<HTMLButtonElement>;
  @ViewChild('shortcutsCloseBtn') shortcutsCloseBtn?: ElementRef<HTMLButtonElement>;
  @ViewChild('tabChecklistBtn') tabChecklistBtn?: ElementRef<HTMLButtonElement>;
  @ViewChild('tabPlansBtn') tabPlansBtn?: ElementRef<HTMLButtonElement>;
  @ViewChild('coordsText') coordsTextEl?: ElementRef<HTMLElement>;

  // Tab State & Video Orientation
  activeTab: 'checklist' | 'plans' = 'checklist';
  videoOrientation = signal<'portrait' | 'landscape'>('portrait');
  isVideoPoppedOut = signal<boolean>(false);
  videoStatus = signal<VideoDockStatus>({
    connectionState: 'idle',
    badgeLabel: '',
    isRemoteMuted: false,
    remoteAudioBlocked: false,
    isMicMuted: false,
    hasLocalMic: false,
    hasError: false,
    hasIncoming: false,
  });

  readonly videoDockPillText = computed(() => {
    const status = this.videoStatus();
    if (status.hasIncoming) return 'ANRUF';
    switch (status.connectionState) {
      case 'live':
        return 'LIVE';
      case 'degraded':
        return 'AUDIO';
      case 'failed':
        return 'FEHLER';
      case 'ended':
        return 'AUS';
      case 'connecting':
      case 'reconnecting':
        return 'VERB';
      default:
        return 'WAIT';
    }
  });

  readonly videoDockAriaLabel = computed(() => {
    const status = this.videoStatus();
    const parts: string[] = [];
    if (status.hasIncoming) {
      parts.push('Eingehender Notruf-Stream');
    } else {
      switch (status.connectionState) {
        case 'live':
          parts.push('Live-Video aktiv');
          break;
        case 'degraded':
          parts.push('Nur Audio aktiv');
          break;
        case 'failed':
          parts.push('Videoverbindung fehlgeschlagen');
          break;
        case 'ended':
          parts.push('Videoverbindung beendet');
          break;
        case 'connecting':
        case 'reconnecting':
          parts.push('Videoverbindung wird aufgebaut');
          break;
        default:
          parts.push('Warte auf Live-Video');
          break;
      }
    }
    if (status.remoteAudioBlocked) {
      parts.push('Ton blockiert');
    } else if (status.isRemoteMuted) {
      parts.push('Ton stumm');
    }
    if (status.connectionState !== 'idle') {
      if (!status.hasLocalMic) {
        parts.push('kein Mikrofon');
      } else if (status.isMicMuted) {
        parts.push('Mikrofon stumm');
      }
    }
    return `${parts.join(', ')} – Video-Fenster fokussieren`;
  });

  // Karten & Standort-Zustände
  isMapPoppedOut = signal<boolean>(false);
  showShortcutsHelp = signal<boolean>(false);
  geocodedAddress = signal<string | null>(null);
  copiedCoords = signal<boolean>(false);
  copyCoordsError = signal<string | null>(null);
  showEndConfirm = signal<boolean>(false);
  isEndConfirmClosing = signal<boolean>(false);
  endConfirmOriginStyle = signal<Record<string, string>>({});

  private endConfirmCloseTimer?: ReturnType<typeof setTimeout>;

  // Nachbearbeitungs-Zustand (Issue 133)
  isPostEmergencyReview = signal<boolean>(false);
  endedEmergencyId = signal<number | null>(null);
  emergencyEndedAt = signal<Date | null>(null);
  hasUnsavedChanges = signal<boolean>(false);
  isFinishingReview = signal<boolean>(false);
  reviewSaveError = signal<string>('');
  confirmingForceExit = signal<boolean>(false);
  geocodeFallbackActive = signal<boolean>(false);
  private initialReviewProtocolSnapshot = '';

  private router = inject(Router);
  public locationService = inject(LocationService);
  public emergencyService = inject(EmergencyService);
  public pdfExportService = inject(PdfExportService);
  public authService = inject(AuthService);
  private callContext = inject(CallContextService);
  private instructionFlow = inject(InstructionFlowService);
  private destroyRef = inject(DestroyRef);

  lastLocation = signal<Notruf | null>(null);
  status = computed(() => (this.lastLocation() ? 'Aktueller Notruf' : 'Kein Standort verfügbar'));
  latitude = computed(() => this.lastLocation()?.latitude ?? null);
  longitude = computed(() => this.lastLocation()?.longitude ?? null);

  durationSeconds = this.emergencyService.durationSeconds;
  emergencyData = this.emergencyService.protocol;

  activeMeta = computed(() => ({
    emergencyId: this.emergencyService.activeEmergencyId(),
    endedAt: null,
    status: 'Aktiv',
  }));

  reviewMeta = computed(() => ({
    emergencyId: this.endedEmergencyId() || this.emergencyService.activeEmergencyId(),
    endedAt: this.emergencyEndedAt(),
    status: 'Nachbearbeitung',
  }));

  private pollingInterval: ReturnType<typeof setInterval> | undefined;
  private locationRequestSub?: Subscription;
  private geocodeRequestSub?: Subscription;
  private copiedCoordsTimer?: ReturnType<typeof setTimeout>;
  private lastLat: number | null = null;
  private lastLng: number | null = null;
  mapRawUrl = signal<string | null>(null);

  // Formatierte Koordinaten für die Anzeige
  formattedCoordinates = computed(() => {
    const lat = this.latitude();
    const lng = this.longitude();
    if (lat === null || lng === null) return '';
    return `${lat.toFixed(5)}° N, ${lng.toFixed(5)}° E`;
  });

  // Angezeigte Adresse (Priorität: Protokoll-Adresse > Geocodierte Adresse > Koordinaten > Placeholder)
  displayAddress = computed(() => {
    const protoAddr = this.emergencyData().address;
    if (protoAddr && protoAddr.trim().length > 0) {
      return protoAddr;
    }
    if (this.geocodedAddress()) {
      return this.geocodedAddress()!;
    }
    const lat = this.latitude();
    const lng = this.longitude();
    if (lat !== null && lng !== null) {
      return `GPS: ${lat.toFixed(5)}° N, ${lng.toFixed(5)}° E`;
    }
    return 'Warte auf GPS-Standort…';
  });

  ngOnInit() {
    this.emergencyService.resetTimer();
    this.emergencyService.startTimer();
    this.fetchLatestLocation();
    this.pollingInterval = setInterval(() => this.fetchLatestLocation(), 5000);
  }

  ngOnDestroy() {
    this.stopLocationPolling();
    if (this.endConfirmCloseTimer) {
      clearTimeout(this.endConfirmCloseTimer);
    }
    if (this.copiedCoordsTimer) {
      clearTimeout(this.copiedCoordsTimer);
      this.copiedCoordsTimer = undefined;
    }
    this.emergencyService.stopTimer();
  }

  private stopLocationPolling(): void {
    if (this.pollingInterval) {
      clearInterval(this.pollingInterval);
      this.pollingInterval = undefined;
    }
    this.locationRequestSub?.unsubscribe();
    this.locationRequestSub = undefined;
    this.geocodeRequestSub?.unsubscribe();
    this.geocodeRequestSub = undefined;
  }

  onVideoOrientationChange(mode: 'portrait' | 'landscape'): void {
    this.videoOrientation.set(mode);
  }

  onVideoPopoutChange(poppedOut: boolean): void {
    this.isVideoPoppedOut.set(poppedOut);
  }

  onVideoStatusChange(status: VideoDockStatus): void {
    this.videoStatus.set(status);
  }

  focusExternalVideo(): void {
    this.videoCallComponent?.focusVideoPopout();
  }

  returnExternalVideo(): void {
    this.videoCallComponent?.closeVideoPopout(true);
  }

  toggleShortcutsHelp(event?: Event): void {
    event?.stopPropagation();
    const opening = !this.showShortcutsHelp();
    this.showShortcutsHelp.set(opening);
    if (opening) {
      setTimeout(() => this.shortcutsCloseBtn?.nativeElement?.focus(), 0);
    }
  }

  onTabKeydown(event: KeyboardEvent): void {
    if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return;
    event.preventDefault();
    this.activeTab = this.activeTab === 'checklist' ? 'plans' : 'checklist';
    const targetBtn =
      this.activeTab === 'checklist'
        ? this.tabChecklistBtn?.nativeElement
        : this.tabPlansBtn?.nativeElement;
    targetBtn?.focus();
  }

  closeShortcutsHelp(restoreFocus = false): void {
    this.showShortcutsHelp.set(false);
    if (restoreFocus && this.shortcutsBtn?.nativeElement?.isConnected) {
      this.shortcutsBtn.nativeElement.focus();
    }
  }

  @HostListener('document:click')
  onDocumentClick(): void {
    if (this.showShortcutsHelp()) {
      this.showShortcutsHelp.set(false);
    }
  }

  onMapPopoutChange(poppedOut: boolean): void {
    this.isMapPoppedOut.set(poppedOut);
  }

  focusExternalMap(): void {
    this.emergencyMapComponent?.focusMapPopout();
  }

  closeExternalMap(): void {
    this.emergencyMapComponent?.closeMapPopout();
  }

  toggleMap(): void {
    if (this.isMapPoppedOut()) {
      this.focusExternalMap();
      return;
    }
    this.emergencyMapComponent?.openMapPopout();
  }

  copyCoordinates() {
    const lat = this.latitude();
    const lng = this.longitude();
    if (lat === null || lng === null) return;

    const text = `${lat.toFixed(6)}, ${lng.toFixed(6)}`;
    this.copyCoordsError.set(null);

    copyTextVerified(text, {
      onSuccess: () => {
        this.copyCoordsError.set(null);
        this.copiedCoords.set(true);
        if (this.copiedCoordsTimer) {
          clearTimeout(this.copiedCoordsTimer);
        }
        this.copiedCoordsTimer = setTimeout(() => {
          this.copiedCoords.set(false);
          this.copiedCoordsTimer = undefined;
        }, 2500);
      },
      onError: () => {
        this.copiedCoords.set(false);
        this.copyCoordsError.set('Kopieren fehlgeschlagen – Koordinaten manuell markieren');
        selectElementText(this.coordsTextEl?.nativeElement);
      },
    });
  }

  dismissCopyCoordsError(): void {
    this.copyCoordsError.set(null);
  }

  @HostListener('window:beforeunload', ['$event'])
  onBeforeUnload(event: BeforeUnloadEvent): void {
    if (
      this.emergencyService.isActive() ||
      (this.isPostEmergencyReview() && this.hasUnsavedChanges())
    ) {
      event.preventDefault();
      event.returnValue = '';
    }
  }

  canDeactivate(): boolean {
    if (this.emergencyService.isActive()) {
      if (!this.showEndConfirm()) {
        this.requestEndCall();
      }
      return false;
    }

    if (this.isPostEmergencyReview() && this.hasUnsavedChanges()) {
      return typeof window === 'undefined'
        ? true
        : window.confirm(
            'Es gibt ungespeicherte Änderungen im Einsatzprotokoll. Seite wirklich verlassen?',
          );
    }

    return true;
  }

  @HostListener('window:keydown', ['$event'])
  handleKeyboardEvent(event: KeyboardEvent): void {
    if (document.fullscreenElement || document.querySelector('.alarm-overlay')) {
      return;
    }

    const target = event.target as HTMLElement | null;
    const tag = target?.tagName?.toLowerCase();
    const isEditable =
      tag === 'input' ||
      tag === 'textarea' ||
      tag === 'select' ||
      !!target?.isContentEditable;

    if (this.showShortcutsHelp() && event.key === 'Escape') {
      event.preventDefault();
      this.closeShortcutsHelp(true);
      return;
    }

    if (this.showEndConfirm()) {
      if (event.key === 'Escape') {
        event.preventDefault();
        this.cancelEndCall();
      }
      return;
    }

    if (this.isPostEmergencyReview()) {
      if (event.key === 'Escape' && this.confirmingForceExit()) {
        event.preventDefault();
        this.cancelForceExitReview();
      }
      return;
    }

    const modalOpen = Boolean(document.querySelector('.mat-mdc-dialog-container'));
    if (
      event.altKey &&
      !event.ctrlKey &&
      !event.metaKey &&
      !modalOpen &&
      (event.key === '1' || event.key === '2')
    ) {
      event.preventDefault();
      this.activeTab = event.key === '1' ? 'checklist' : 'plans';
      return;
    }

    if (
      !isEditable &&
      !modalOpen &&
      !event.ctrlKey &&
      !event.metaKey &&
      !event.altKey &&
      (event.key === 'm' || event.key === 'M') &&
      this.mapRawUrl() !== null
    ) {
      event.preventDefault();
      this.toggleMap();
    }
  }

  requestEndCall(event?: Event) {
    if (this.endConfirmCloseTimer) {
      clearTimeout(this.endConfirmCloseTimer);
      this.endConfirmCloseTimer = undefined;
    }

    const triggerEl = resolveTriggerElement(event) ?? this.endCallBtn?.nativeElement ?? null;
    this.endConfirmOriginStyle.set(computeOriginVars(triggerEl));
    this.isEndConfirmClosing.set(false);
    this.showEndConfirm.set(true);
  }

  cancelEndCall() {
    if (!this.showEndConfirm() || this.isEndConfirmClosing()) return;

    const triggerEl = this.endCallBtn?.nativeElement ?? null;
    this.endConfirmOriginStyle.set(computeOriginVars(triggerEl));
    this.isEndConfirmClosing.set(true);
    this.endConfirmCloseTimer = setTimeout(() => {
      this.showEndConfirm.set(false);
      this.isEndConfirmClosing.set(false);
      this.endConfirmCloseTimer = undefined;
      if (triggerEl?.isConnected) {
        triggerEl.focus();
      }
    }, ORIGIN_CLOSE_DURATION_MS);
  }

  confirmEndCall() {
    if (this.endConfirmCloseTimer) {
      clearTimeout(this.endConfirmCloseTimer);
      this.endConfirmCloseTimer = undefined;
    }
    this.isEndConfirmClosing.set(false);
    this.showEndConfirm.set(false);
    this.endCall();
  }

  endCall() {
    this.stopLocationPolling();
    const activeId = this.emergencyService.activeEmergencyId();
    this.endedEmergencyId.set(activeId);
    this.emergencyEndedAt.set(new Date());

    this.emergencyMapComponent?.closeMapPopout();

    if (this.videoCallComponent) {
      this.videoCallComponent.endCall(false);
    }

    // Live-Maßnahmenverlauf (inkl. Abschlusszeitpunkten) ins Einsatzprotokoll übernehmen
    const history = this.instructionFlow.buildHistory();
    if (history.length > 0) {
      this.emergencyService.protocol.update((p) => ({
        ...p,
        instructionHistory: JSON.stringify(history),
      }));
    }
    this.instructionFlow.reset();

    // Protokoll für Nachbearbeitung offen halten (Backend-Abschluss erst beim Beenden des Reviews, F28)
    this.emergencyService.endEmergency(true);
    this.initialReviewProtocolSnapshot = JSON.stringify({ ...this.emergencyData() });
    this.hasUnsavedChanges.set(false);
    this.reviewSaveError.set('');
    this.confirmingForceExit.set(false);
    this.isFinishingReview.set(false);
    this.isPostEmergencyReview.set(true);
  }

  onReviewProtocolChanged(updated: EmergencyProtocol): void {
    this.emergencyService.protocol.set(updated);
    this.reviewSaveError.set('');
    this.confirmingForceExit.set(false);
    this.hasUnsavedChanges.set(JSON.stringify(updated) !== this.initialReviewProtocolSnapshot);
  }

  requestForceExitReview(): void {
    if (this.isFinishingReview()) return;
    this.confirmingForceExit.set(true);
  }

  cancelForceExitReview(): void {
    this.confirmingForceExit.set(false);
  }

  dismissReviewSaveError(): void {
    this.reviewSaveError.set('');
    this.confirmingForceExit.set(false);
  }

  exportPdf() {
    this.pdfExportService.exportProtocol(this.emergencyData(), this.reviewMeta());
  }

  finishReviewAndExit() {
    if (this.isFinishingReview()) return;

    this.reviewSaveError.set('');
    this.confirmingForceExit.set(false);
    this.isFinishingReview.set(true);

    this.emergencyService
      .saveActiveProtocol()
      .pipe(switchMap(() => this.emergencyService.closeActiveEmergency()))
      .subscribe({
        next: () => {
          this.isFinishingReview.set(false);
          this.isPostEmergencyReview.set(false);
          this.hasUnsavedChanges.set(false);
          this.emergencyService.clearActiveEmergency();
          this.router.navigate(['/dashboard']);
        },
        error: (err) => {
          console.error('Fehler beim abschließenden Speichern des Protokolls', err);
          this.isFinishingReview.set(false);
          this.reviewSaveError.set(
            'Das Einsatzprotokoll konnte nicht gespeichert werden. Bitte erneut versuchen.',
          );
        },
      });
  }

  forceExitReviewToDashboard(): void {
    if (this.isFinishingReview()) return;
    this.reviewSaveError.set('');
    this.confirmingForceExit.set(false);
    this.isPostEmergencyReview.set(false);
    this.hasUnsavedChanges.set(false);
    this.emergencyService.closeActiveEmergency().subscribe({ error: () => {} });
    this.emergencyService.clearActiveEmergency();
    this.router.navigate(['/dashboard']);
  }

  fetchLatestLocation() {
    if (this.isPostEmergencyReview() || this.endedEmergencyId() !== null) {
      return;
    }

    const activeCallerId =
      this.emergencyService.activeCallerId() ?? this.callContext.getActiveCallId();
    if (!activeCallerId) {
      return;
    }

    const activeLocation = this.emergencyService.currentLocation();
    if (activeLocation && activeLocation.userId === activeCallerId) {
      this.applyLocation(activeLocation);
      return;
    }

    this.locationRequestSub?.unsubscribe();
    this.locationRequestSub = this.locationService
      .getLocations()
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (locations) => {
          if (this.isPostEmergencyReview() || this.endedEmergencyId() !== null) {
            return;
          }
          const matching = (locations ?? []).filter((loc) => loc.userId === activeCallerId);
          if (matching.length > 0) {
            this.applyLocation(matching[matching.length - 1]);
          }
        },
        error: () => {
          // Bestehenden Standort bei kurzzeitigem Netzwerkfehler beibehalten
        },
      });
  }

  private applyLocation(location: Notruf) {
    this.lastLocation.set(location);
    const shouldRefreshMap =
      this.lastLat === null ||
      this.lastLng === null ||
      haversineDistanceMeters(
        { lat: this.lastLat, lng: this.lastLng },
        { lat: location.latitude, lng: location.longitude },
      ) >= MAP_JITTER_THRESHOLD_METERS;

    if (shouldRefreshMap) {
      this.lastLat = location.latitude;
      this.lastLng = location.longitude;
      this.mapRawUrl.set(this.buildMapRawUrl(location.latitude, location.longitude));
      this.reverseGeocode(location.latitude, location.longitude);
    }
  }

  private reverseGeocode(lat: number, lng: number) {
    if (this.isPostEmergencyReview() || this.endedEmergencyId() !== null) {
      return;
    }
    this.geocodeRequestSub?.unsubscribe();
    this.geocodeRequestSub = this.locationService
      .reverseGeocode(lat, lng)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (res) => {
          if (this.isPostEmergencyReview() || this.endedEmergencyId() !== null) {
            return;
          }
          const formatted = res?.address?.trim() ?? '';
          if (formatted) {
            this.geocodedAddress.set(formatted);
            this.geocodeFallbackActive.set(false);
            // Wenn das Notfallprotokoll noch keine Adresse hat, automatisch befüllen
            if (!this.emergencyService.protocol().address) {
              this.emergencyService.updateProtocol({ address: formatted });
            }
          } else {
            this.geocodeFallbackActive.set(true);
          }
        },
        error: () => {
          this.geocodeFallbackActive.set(true);
        },
      });
  }

  private buildMapRawUrl(lat: number, lng: number): string {
    return `https://maps.google.com/maps?q=${lat},${lng}&z=16&output=embed`;
  }

  formatTime(seconds: number): string {
    const safe = Math.max(0, Math.floor(seconds));
    const h = Math.floor(safe / 3600);
    const m = Math.floor((safe % 3600) / 60);
    const s = safe % 60;
    return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
  }
}
