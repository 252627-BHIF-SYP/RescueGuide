import {
  Component,
  ElementRef,
  HostListener,
  OnDestroy,
  ViewChild,
  computed,
  effect,
  inject,
  input,
  output,
  signal,
  untracked,
} from '@angular/core';
import { CommonModule } from '@angular/common';
import { DomSanitizer, SafeResourceUrl } from '@angular/platform-browser';
import { MatIcon } from '@angular/material/icon';
import { CdkTrapFocus } from '@angular/cdk/a11y';
import {
  PopoutIconName,
  PopoutWindowHandle,
  PopoutWindowService,
  createPopoutIcon,
} from '../services/popout-window.service';
import { copyTextVerified, selectElementText } from '../utils/clipboard.util';
import {
  GeoPoint,
  MAP_JITTER_THRESHOLD_METERS,
  haversineDistanceMeters,
  parseCoordinatesFromMapUrl,
} from '../utils/geo.util';

const IFRAME_LOAD_TIMEOUT_MS = 10000;
const GOOGLE_MAPS_EMBED_PREFIX = 'https://maps.google.com/maps?';

const POPOUT_MAP_CSS = `
  .popout-map-frame {
    position: relative;
    z-index: 2;
    width: 100%;
    height: 100%;
    border: 0;
    display: block;
  }
  .popout-alert-actions {
    display: flex;
    align-items: center;
    gap: 8px;
    flex-shrink: 0;
  }
`;

@Component({
  selector: 'app-emergency-map',
  standalone: true,
  imports: [CommonModule, MatIcon, CdkTrapFocus],
  templateUrl: './emergency-map.html',
  styleUrl: './emergency-map.scss',
})
export class EmergencyMap implements OnDestroy {
  @ViewChild('inlineCoordsText') inlineCoordsTextEl?: ElementRef<HTMLElement>;

  rawMapUrl = input<string | null>(null);
  displayAddress = input<string>('');
  formattedCoordinates = input<string>('');

  popoutChange = output<boolean>();

  isPoppedOut = signal<boolean>(false);
  popoutBlocked = signal<boolean>(false);
  isInlineOpen = signal<boolean>(false);
  hasPendingLocationShift = signal<boolean>(false);

  iframeLoading = signal<boolean>(false);
  iframeTimedOut = signal<boolean>(false);
  inlineCopiedLocation = signal<boolean>(false);
  inlineCopyError = signal<string | null>(null);
  readonly inlineReloadNonce = signal<number>(0);

  private readonly activeInlineUrl = signal<string | null>(null);

  readonly externalMapUrl = computed<string | null>(() => {
    const raw = this.rawMapUrl();
    if (!raw || !raw.startsWith(GOOGLE_MAPS_EMBED_PREFIX)) {
      return null;
    }
    return raw.replace('&output=embed', '').replace('output=embed&', '');
  });

  readonly safeInlineMapUrl = computed<SafeResourceUrl | null>(() => {
    const url = this.activeInlineUrl();
    if (!url || !url.startsWith(GOOGLE_MAPS_EMBED_PREFIX)) {
      return null;
    }
    return this.sanitizer.bypassSecurityTrustResourceUrl(url);
  });

  private popoutService = inject(PopoutWindowService);
  private sanitizer = inject(DomSanitizer);

  private popoutHandle: PopoutWindowHandle | null = null;
  private popoutIframeEl: HTMLIFrameElement | null = null;
  private popoutStandbyEl: HTMLElement | null = null;
  private popoutStandbyTitleEl: HTMLElement | null = null;
  private popoutStandbySubEl: HTMLElement | null = null;
  private popoutHeadingEl: HTMLElement | null = null;
  private popoutMetaEl: HTMLElement | null = null;
  private popoutAddressEl: HTMLElement | null = null;
  private popoutCoordsEl: HTMLElement | null = null;
  private popoutCopyBtnEl: HTMLButtonElement | null = null;
  private popoutAlertBarEl: HTMLElement | null = null;
  private popoutCurrentSrc: string | null = null;

  private lastLoadedCoords: GeoPoint | null = null;
  private popoutCopyTimer?: ReturnType<typeof setTimeout>;
  private inlineCopyTimer?: ReturnType<typeof setTimeout>;
  private popoutLoadTimeoutTimer?: ReturnType<typeof setTimeout>;
  private inlineLoadTimeoutTimer?: ReturnType<typeof setTimeout>;

  constructor() {
    effect(() => {
      const rawUrl = this.rawMapUrl();
      this.displayAddress();
      this.formattedCoordinates();

      untracked(() => {
        if (this.isPoppedOut()) {
          this.syncPopoutContent();
        }
        if (this.isInlineOpen()) {
          this.syncInlineContent(rawUrl);
        }
      });
    });
  }

  ngOnDestroy(): void {
    this.clearTimers();
    this.closeMapPopout();
  }

  @HostListener('window:beforeunload')
  onWindowBeforeUnload(): void {
    this.closeMapPopout();
  }

  @HostListener('window:keydown.escape', ['$event'])
  onEscapeKey(event: Event): void {
    if (this.isInlineOpen()) {
      event.preventDefault();
      this.closeInlineFallback();
    }
  }

  openMapPopout(): void {
    const rawUrl = this.rawMapUrl();
    if (!rawUrl) {
      return;
    }

    if (this.popoutHandle && this.popoutHandle.isOpen()) {
      this.popoutHandle.focus();
      if (!this.isPoppedOut()) {
        this.isPoppedOut.set(true);
        this.popoutChange.emit(true);
      }
      this.syncPopoutContent();
      return;
    }

    const features =
      'popup=yes,resizable=yes,scrollbars=no,menubar=no,toolbar=no,location=no,status=no,width=960,height=640';

    const handle = this.popoutService.openPopout({
      windowName: 'rg-emergency-map-popout',
      features,
      title: 'RescueGuide+ – Einsatzort-Karte',
      headingText: 'Einsatzort-Karte',
      extraCss: POPOUT_MAP_CSS,
      onClose: () => this.handlePopoutClosed(),
    });

    if (!handle) {
      this.popoutBlocked.set(true);
      this.openInlineFallback();
      return;
    }

    this.popoutBlocked.set(false);
    this.isInlineOpen.set(false);
    this.popoutHandle = handle;
    this.populatePopoutDocument(handle);
    if (!this.isPoppedOut()) {
      this.isPoppedOut.set(true);
      this.popoutChange.emit(true);
    }
    this.syncPopoutContent();
    handle.focus();
  }

  openInlineFallback(): void {
    const rawUrl = this.rawMapUrl();
    if (!rawUrl) return;
    this.isInlineOpen.set(true);
    this.inlineCopyError.set(null);
    this.inlineCopiedLocation.set(false);
    this.loadInlineUrl(rawUrl);
  }

  closeInlineFallback(): void {
    this.clearInlineLoadTimeout();
    this.isInlineOpen.set(false);
    this.iframeLoading.set(false);
    this.iframeTimedOut.set(false);
    this.inlineCopyError.set(null);
  }

  dismissPopoutBlocked(): void {
    this.popoutBlocked.set(false);
  }

  focusMapPopout(): void {
    if (this.popoutHandle && this.popoutHandle.isOpen()) {
      this.popoutHandle.focus();
    } else {
      this.handlePopoutClosed();
    }
  }

  closeMapPopout(): void {
    this.clearTimers();
    this.closeInlineFallback();
    this.popoutBlocked.set(false);

    const handle = this.popoutHandle;
    if (handle) {
      handle.close();
    } else {
      this.handlePopoutClosed();
    }
  }

  recenterMap(): void {
    const rawUrl = this.rawMapUrl();
    if (!rawUrl) return;

    this.lastLoadedCoords = parseCoordinatesFromMapUrl(rawUrl);
    this.hasPendingLocationShift.set(false);

    if (this.popoutHandle?.isOpen() && this.popoutIframeEl) {
      this.loadPopoutUrl(rawUrl, true);
    }
    if (this.isInlineOpen()) {
      this.loadInlineUrl(rawUrl, true);
    }
  }

  onInlineIframeLoad(): void {
    this.clearInlineLoadTimeout();
    this.iframeLoading.set(false);
    this.iframeTimedOut.set(false);
  }

  getCopyableCoordinatesText(): string {
    const parsed = parseCoordinatesFromMapUrl(this.rawMapUrl());
    if (parsed) {
      return `${parsed.lat.toFixed(6)}, ${parsed.lng.toFixed(6)}`;
    }
    return this.formattedCoordinates().trim();
  }

  copyInlineLocation(): void {
    const coordsText = this.getCopyableCoordinatesText();
    if (!coordsText) return;

    this.inlineCopyError.set(null);
    copyTextVerified(coordsText, {
      onSuccess: () => {
        this.inlineCopiedLocation.set(true);
        if (this.inlineCopyTimer) {
          clearTimeout(this.inlineCopyTimer);
        }
        this.inlineCopyTimer = setTimeout(() => {
          this.inlineCopiedLocation.set(false);
          this.inlineCopyTimer = undefined;
        }, 2500);
      },
      onError: () => {
        this.inlineCopiedLocation.set(false);
        this.inlineCopyError.set('Kopieren fehlgeschlagen – Koordinaten manuell markieren (Strg+C).');
        selectElementText(this.inlineCoordsTextEl?.nativeElement);
      },
    });
  }

  copyPopoutLocation(): void {
    const coordsText = this.getCopyableCoordinatesText();
    if (!coordsText || !this.rawMapUrl()) {
      return;
    }

    const doc = this.popoutHandle?.document ?? document;
    const win = this.popoutHandle?.window ?? window;

    copyTextVerified(coordsText, {
      targetDoc: doc,
      targetWin: win,
      onSuccess: () => {
        this.clearPopoutAlert();
        if (!this.popoutCopyBtnEl) return;
        this.popoutCopyBtnEl.classList.remove('copy-error');
        this.popoutCopyBtnEl.classList.add('copied');
        this.setPopoutButtonContent(doc, this.popoutCopyBtnEl, 'check', 'Standort kopiert');
        this.popoutCopyBtnEl.setAttribute('aria-label', 'Standort kopiert');
        if (this.popoutCopyTimer) {
          clearTimeout(this.popoutCopyTimer);
        }
        this.popoutCopyTimer = setTimeout(() => {
          if (this.popoutCopyBtnEl) {
            this.popoutCopyBtnEl.classList.remove('copied');
            this.setPopoutButtonContent(
              doc,
              this.popoutCopyBtnEl,
              'content_copy',
              'Standort kopieren',
            );
            this.popoutCopyBtnEl.setAttribute(
              'aria-label',
              'GPS-Koordinaten in Zwischenablage kopieren',
            );
          }
          this.popoutCopyTimer = undefined;
        }, 2500);
      },
      onError: () => {
        if (this.popoutCopyBtnEl) {
          this.popoutCopyBtnEl.classList.remove('copied');
          this.popoutCopyBtnEl.classList.add('copy-error');
          this.setPopoutButtonContent(
            doc,
            this.popoutCopyBtnEl,
            'content_copy',
            'Kopieren fehlgeschlagen',
          );
        }
        this.showPopoutAlert('Kopieren fehlgeschlagen – Koordinaten manuell markieren.');
        selectElementText(this.popoutCoordsEl, doc, win);
      },
    });
  }

  private handlePopoutClosed(): void {
    this.clearPopoutTimers();
    this.popoutHandle = null;
    this.popoutIframeEl = null;
    this.popoutStandbyEl = null;
    this.popoutStandbyTitleEl = null;
    this.popoutStandbySubEl = null;
    this.popoutHeadingEl = null;
    this.popoutMetaEl = null;
    this.popoutAddressEl = null;
    this.popoutCoordsEl = null;
    this.popoutCopyBtnEl = null;
    this.popoutAlertBarEl = null;
    this.popoutCurrentSrc = null;

    if (this.isPoppedOut()) {
      this.isPoppedOut.set(false);
      this.popoutChange.emit(false);
    }
  }

  private populatePopoutDocument(handle: PopoutWindowHandle): void {
    const doc = handle.document;

    const metaOverlay = doc.createElement('div');
    metaOverlay.className = 'popout-identity-pill popout-live';
    const iconBubble = doc.createElement('div');
    iconBubble.className = 'popout-icon-bubble is-danger';
    iconBubble.appendChild(createPopoutIcon(doc, 'location_on'));
    const pillText = doc.createElement('div');
    pillText.className = 'popout-pill-text';
    const addressLabel = doc.createElement('span');
    addressLabel.className = 'popout-caller';
    const coordsChip = doc.createElement('span');
    coordsChip.className = 'popout-coords-chip';
    pillText.append(addressLabel, coordsChip);
    metaOverlay.append(iconBubble, pillText);
    handle.titleGroupEl.appendChild(metaOverlay);

    const copyBtn = doc.createElement('button');
    copyBtn.type = 'button';
    copyBtn.className = 'popout-copy-btn';
    this.setPopoutButtonContent(doc, copyBtn, 'content_copy', 'Standort kopieren');
    copyBtn.title = 'GPS-Koordinaten in Zwischenablage kopieren';
    copyBtn.setAttribute('aria-label', 'GPS-Koordinaten in Zwischenablage kopieren');
    copyBtn.addEventListener('click', () => this.copyPopoutLocation());

    const returnBtn = doc.createElement('button');
    returnBtn.type = 'button';
    returnBtn.className = 'popout-return-btn';
    this.setPopoutButtonContent(doc, returnBtn, 'close', 'Schließen');
    returnBtn.title = 'Karten-Fenster schließen (Esc)';
    returnBtn.addEventListener('click', () => this.closeMapPopout());

    handle.headerActionsEl.appendChild(returnBtn);
    handle.controlsEl.appendChild(copyBtn);

    const iframe = doc.createElement('iframe');
    iframe.className = 'popout-map-frame';
    iframe.title = 'Einsatzort auf Google Maps';
    iframe.setAttribute('allowfullscreen', '');
    iframe.setAttribute('referrerpolicy', 'no-referrer-when-downgrade');
    iframe.addEventListener('load', () => {
      this.clearPopoutLoadTimeout();
      this.clearPopoutAlert();
      if (this.popoutStandbyEl && this.rawMapUrl() !== null) {
        this.popoutStandbyEl.style.display = 'none';
      }
    });

    const standby = doc.createElement('div');
    standby.className = 'popout-standby';
    const standbyTitle = doc.createElement('strong');
    standbyTitle.textContent = 'Karte wird geladen…';
    const standbySub = doc.createElement('span');
    standbySub.textContent = 'Die Einsatzort-Karte wird aktualisiert.';
    standby.append(standbyTitle, standbySub);

    const alertBar = doc.createElement('div');
    alertBar.className = 'popout-alert-bar';
    alertBar.setAttribute('role', 'alert');
    alertBar.style.display = 'none';

    handle.stageEl.append(iframe, standby, alertBar);

    this.popoutIframeEl = iframe;
    this.popoutStandbyEl = standby;
    this.popoutStandbyTitleEl = standbyTitle;
    this.popoutStandbySubEl = standbySub;
    this.popoutHeadingEl = handle.headingEl;
    this.popoutMetaEl = metaOverlay;
    this.popoutAddressEl = addressLabel;
    this.popoutCoordsEl = coordsChip;
    this.popoutCopyBtnEl = copyBtn;
    this.popoutAlertBarEl = alertBar;
    this.popoutCurrentSrc = null;
  }

  private syncPopoutContent(): void {
    if (!this.popoutHandle?.isOpen() || !this.popoutIframeEl) {
      return;
    }

    const rawUrl = this.rawMapUrl();
    const address = this.displayAddress();
    const coords = this.formattedCoordinates();
    const tooltip = coords && address !== coords ? `${address} (${coords})` : address;

    if (this.popoutMetaEl && this.popoutAddressEl) {
      const hasLocation = rawUrl !== null;
      this.popoutMetaEl.style.display = hasLocation ? 'inline-flex' : 'none';
      this.popoutAddressEl.textContent = address;
      this.popoutAddressEl.title = tooltip;
      if (this.popoutCoordsEl) {
        this.popoutCoordsEl.textContent = coords;
        this.popoutCoordsEl.style.display = coords ? 'block' : 'none';
      }
      if (this.popoutHeadingEl) {
        this.popoutHeadingEl.classList.toggle('sr-only', hasLocation);
      }
    }

    if (this.popoutCopyBtnEl) {
      this.popoutCopyBtnEl.disabled = !rawUrl || this.getCopyableCoordinatesText().length === 0;
    }

    if (!rawUrl) {
      this.popoutCurrentSrc = null;
      this.lastLoadedCoords = null;
      this.hasPendingLocationShift.set(false);
      this.clearPopoutLoadTimeout();
      this.popoutIframeEl.style.display = 'none';
      if (this.popoutStandbyTitleEl) {
        this.popoutStandbyTitleEl.textContent = 'Kein Standort verfügbar';
      }
      if (this.popoutStandbySubEl) {
        this.popoutStandbySubEl.textContent =
          'Sobald GPS-Koordinaten vorliegen, erscheint die Einsatzort-Karte automatisch hier.';
      }
      if (this.popoutStandbyEl) {
        this.popoutStandbyEl.style.display = 'flex';
      }
      return;
    }

    this.popoutIframeEl.style.display = 'block';
    if (this.popoutCurrentSrc !== rawUrl) {
      if (this.shouldReloadMapForUrl(rawUrl, this.popoutCurrentSrc)) {
        this.loadPopoutUrl(rawUrl);
      } else {
        this.hasPendingLocationShift.set(true);
      }
    }
  }

  private syncInlineContent(rawUrl: string | null): void {
    if (!rawUrl) {
      this.activeInlineUrl.set(null);
      this.lastLoadedCoords = null;
      this.hasPendingLocationShift.set(false);
      this.clearInlineLoadTimeout();
      return;
    }

    const current = this.activeInlineUrl();
    if (current !== rawUrl) {
      if (this.shouldReloadMapForUrl(rawUrl, current)) {
        this.loadInlineUrl(rawUrl);
      } else {
        this.hasPendingLocationShift.set(true);
      }
    }
  }

  private shouldReloadMapForUrl(nextUrl: string, currentUrl: string | null): boolean {
    if (!currentUrl || !this.lastLoadedCoords) {
      return true;
    }
    const nextCoords = parseCoordinatesFromMapUrl(nextUrl);
    if (!nextCoords) {
      return true;
    }
    return haversineDistanceMeters(this.lastLoadedCoords, nextCoords) >= MAP_JITTER_THRESHOLD_METERS;
  }

  private loadPopoutUrl(rawUrl: string, force = false): void {
    if (!this.popoutIframeEl) return;
    if (!force && this.popoutCurrentSrc === rawUrl) return;

    const needsSameUrlBounce = force && this.popoutIframeEl.getAttribute('src') === rawUrl;
    this.popoutCurrentSrc = rawUrl;
    this.lastLoadedCoords = parseCoordinatesFromMapUrl(rawUrl);
    this.hasPendingLocationShift.set(false);
    this.clearPopoutAlert();

    if (this.popoutStandbyTitleEl) {
      this.popoutStandbyTitleEl.textContent = 'Karte wird geladen…';
    }
    if (this.popoutStandbySubEl) {
      this.popoutStandbySubEl.textContent = 'Die Einsatzort-Karte wird aktualisiert.';
    }
    if (this.popoutStandbyEl) {
      this.popoutStandbyEl.style.display = 'flex';
    }

    this.clearPopoutLoadTimeout();
    this.popoutLoadTimeoutTimer = setTimeout(() => {
      this.showPopoutAlert(
        'Karten-Vorschau reagiert nicht – bitte extern öffnen oder erneut laden.',
        true,
      );
    }, IFRAME_LOAD_TIMEOUT_MS);

    if (needsSameUrlBounce) {
      this.popoutIframeEl.src = 'about:blank';
      setTimeout(() => {
        if (this.popoutIframeEl && this.popoutCurrentSrc === rawUrl) {
          this.popoutIframeEl.src = rawUrl;
        }
      }, 0);
    } else {
      this.popoutIframeEl.src = rawUrl;
    }
  }

  private loadInlineUrl(rawUrl: string, force = false): void {
    if (!force && this.activeInlineUrl() === rawUrl) return;
    if (force) {
      this.inlineReloadNonce.update((n) => n + 1);
    }
    this.lastLoadedCoords = parseCoordinatesFromMapUrl(rawUrl);
    this.hasPendingLocationShift.set(false);
    this.iframeLoading.set(true);
    this.iframeTimedOut.set(false);
    this.activeInlineUrl.set(rawUrl);

    this.clearInlineLoadTimeout();
    this.inlineLoadTimeoutTimer = setTimeout(() => {
      this.iframeLoading.set(false);
      this.iframeTimedOut.set(true);
    }, IFRAME_LOAD_TIMEOUT_MS);
  }

  private setPopoutButtonContent(
    doc: Document,
    el: HTMLButtonElement | HTMLAnchorElement,
    iconName: PopoutIconName,
    label: string,
  ): void {
    const labelSpan = doc.createElement('span');
    labelSpan.textContent = label;
    el.replaceChildren(createPopoutIcon(doc, iconName), labelSpan);
  }

  private showPopoutAlert(message: string, includeRetry = false): void {
    const bar = this.popoutAlertBarEl;
    const doc = this.popoutHandle?.document;
    if (!bar || !doc) return;

    bar.replaceChildren();
    const msgSpan = doc.createElement('span');
    msgSpan.textContent = message;
    bar.appendChild(msgSpan);

    const actions = doc.createElement('div');
    actions.className = 'popout-alert-actions';

    if (includeRetry) {
      const retryBtn = doc.createElement('button');
      retryBtn.type = 'button';
      retryBtn.className = 'popout-btn';
      retryBtn.textContent = 'Erneut laden';
      retryBtn.addEventListener('click', () => this.recenterMap());
      actions.appendChild(retryBtn);
    }

    const extUrl = this.externalMapUrl();
    if (includeRetry && extUrl) {
      const link = doc.createElement('a');
      link.className = 'popout-btn';
      link.href = extUrl;
      link.target = '_blank';
      link.rel = 'noopener noreferrer';
      link.textContent = 'In Google Maps öffnen';
      actions.appendChild(link);
    }

    const dismissBtn = doc.createElement('button');
    dismissBtn.type = 'button';
    dismissBtn.className = 'popout-btn';
    dismissBtn.textContent = 'OK';
    dismissBtn.addEventListener('click', () => this.clearPopoutAlert());
    actions.appendChild(dismissBtn);

    bar.appendChild(actions);
    bar.style.display = 'flex';
  }

  private clearPopoutAlert(): void {
    if (this.popoutAlertBarEl) {
      this.popoutAlertBarEl.style.display = 'none';
      this.popoutAlertBarEl.replaceChildren();
    }
  }

  private clearPopoutLoadTimeout(): void {
    if (this.popoutLoadTimeoutTimer) {
      clearTimeout(this.popoutLoadTimeoutTimer);
      this.popoutLoadTimeoutTimer = undefined;
    }
  }

  private clearInlineLoadTimeout(): void {
    if (this.inlineLoadTimeoutTimer) {
      clearTimeout(this.inlineLoadTimeoutTimer);
      this.inlineLoadTimeoutTimer = undefined;
    }
  }

  private clearPopoutTimers(): void {
    this.clearPopoutLoadTimeout();
    if (this.popoutCopyTimer) {
      clearTimeout(this.popoutCopyTimer);
      this.popoutCopyTimer = undefined;
    }
  }

  private clearTimers(): void {
    this.clearPopoutTimers();
    this.clearInlineLoadTimeout();
    if (this.inlineCopyTimer) {
      clearTimeout(this.inlineCopyTimer);
      this.inlineCopyTimer = undefined;
    }
  }
}
