import {
  Component,
  HostListener,
  OnDestroy,
  effect,
  input,
  output,
  signal,
} from '@angular/core';
import { CommonModule } from '@angular/common';

@Component({
  selector: 'app-emergency-map',
  standalone: true,
  imports: [CommonModule],
  templateUrl: './emergency-map.html',
  styleUrl: './emergency-map.scss',
})
export class EmergencyMap implements OnDestroy {
  rawMapUrl = input<string | null>(null);
  displayAddress = input<string>('');
  formattedCoordinates = input<string>('');

  popoutChange = output<boolean>();

  isPoppedOut = signal<boolean>(false);
  popoutBlocked = signal<boolean>(false);

  private popoutWindow: Window | null = null;
  private popoutIframeEl: HTMLIFrameElement | null = null;
  private popoutStandbyEl: HTMLElement | null = null;
  private popoutStandbyTitleEl: HTMLElement | null = null;
  private popoutStandbySubEl: HTMLElement | null = null;
  private popoutHeadingEl: HTMLElement | null = null;
  private popoutMetaEl: HTMLElement | null = null;
  private popoutAddressEl: HTMLElement | null = null;
  private popoutCopyBtnEl: HTMLButtonElement | null = null;
  private popoutCurrentSrc: string | null = null;
  private popoutClosePollTimer?: ReturnType<typeof setInterval>;
  private popoutBlockedTimer?: ReturnType<typeof setTimeout>;
  private popoutCopyTimer?: ReturnType<typeof setTimeout>;

  constructor() {
    effect(() => {
      this.rawMapUrl();
      this.displayAddress();
      this.formattedCoordinates();

      if (this.isPoppedOut()) {
        this.syncPopoutContent();
      }
    });
  }

  ngOnDestroy(): void {
    if (this.popoutBlockedTimer) {
      clearTimeout(this.popoutBlockedTimer);
      this.popoutBlockedTimer = undefined;
    }
    if (this.popoutCopyTimer) {
      clearTimeout(this.popoutCopyTimer);
      this.popoutCopyTimer = undefined;
    }
    this.closeMapPopout();
  }

  @HostListener('window:beforeunload')
  onWindowBeforeUnload(): void {
    this.closeMapPopout();
  }

  openMapPopout(): void {
    if (!this.rawMapUrl()) {
      return;
    }

    if (this.popoutWindow && !this.popoutWindow.closed) {
      this.popoutWindow.focus();
      if (!this.isPoppedOut()) {
        this.isPoppedOut.set(true);
        this.popoutChange.emit(true);
      }
      this.syncPopoutContent();
      return;
    }

    const features =
      'popup=yes,resizable=yes,scrollbars=no,menubar=no,toolbar=no,location=no,status=no,width=960,height=640';

    const popup = window.open('', 'rg-emergency-map-popout', features);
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
    this.syncPopoutContent();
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

  focusMapPopout(): void {
    if (this.popoutWindow && !this.popoutWindow.closed) {
      this.popoutWindow.focus();
    } else {
      this.handlePopoutClosed();
    }
  }

  closeMapPopout(): void {
    if (this.popoutClosePollTimer) {
      clearInterval(this.popoutClosePollTimer);
      this.popoutClosePollTimer = undefined;
    }
    const win = this.popoutWindow;
    this.handlePopoutClosed();
    if (win && !win.closed) {
      win.close();
    }
  }

  copyPopoutAddress(): void {
    const address = this.displayAddress().trim();
    if (!address || !this.rawMapUrl()) {
      return;
    }

    const clipboard = this.popoutWindow?.navigator?.clipboard ?? navigator.clipboard;
    const applyCopiedState = () => {
      if (!this.popoutCopyBtnEl) return;
      this.popoutCopyBtnEl.classList.add('copied');
      this.popoutCopyBtnEl.textContent = 'Adresse kopiert';
      this.popoutCopyBtnEl.setAttribute('aria-label', 'Adresse kopiert');
      if (this.popoutCopyTimer) {
        clearTimeout(this.popoutCopyTimer);
      }
      this.popoutCopyTimer = setTimeout(() => {
        if (this.popoutCopyBtnEl) {
          this.popoutCopyBtnEl.classList.remove('copied');
          this.popoutCopyBtnEl.textContent = 'Adresse kopieren';
          this.popoutCopyBtnEl.setAttribute('aria-label', 'Einsatzadresse in Zwischenablage kopieren');
        }
        this.popoutCopyTimer = undefined;
      }, 2500);
    };

    if (clipboard?.writeText) {
      clipboard
        .writeText(address)
        .then(applyCopiedState)
        .catch(applyCopiedState);
    } else {
      applyCopiedState();
    }
  }

  private handlePopoutClosed(): void {
    if (this.popoutClosePollTimer) {
      clearInterval(this.popoutClosePollTimer);
      this.popoutClosePollTimer = undefined;
    }
    if (this.popoutCopyTimer) {
      clearTimeout(this.popoutCopyTimer);
      this.popoutCopyTimer = undefined;
    }
    this.popoutWindow = null;
    this.popoutIframeEl = null;
    this.popoutStandbyEl = null;
    this.popoutStandbyTitleEl = null;
    this.popoutStandbySubEl = null;
    this.popoutHeadingEl = null;
    this.popoutMetaEl = null;
    this.popoutAddressEl = null;
    this.popoutCopyBtnEl = null;
    this.popoutCurrentSrc = null;

    if (this.isPoppedOut()) {
      this.isPoppedOut.set(false);
      this.popoutChange.emit(false);
    }
  }

  private buildPopoutDocument(popup: Window): void {
    const doc = popup.document;
    doc.title = 'RescueGuide+ – Einsatzort-Karte';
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
        background: #2353a1;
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
      .popout-copy-btn,
      .popout-return-btn {
        appearance: none;
        border: 1px solid rgba(255, 255, 255, 0.2);
        background: rgba(255, 255, 255, 0.06);
        color: #f8fafc;
        font-family: inherit;
        font-size: 0.76rem;
        font-weight: 600;
        min-height: 28px;
        padding: 4px 10px;
        border-radius: 4px;
        cursor: pointer;
        transition: background-color 150ms ease-out, color 150ms ease-out, border-color 150ms ease-out;
      }
      .popout-copy-btn:hover:not(:disabled) {
        background: #2353a1;
        border-color: rgba(255, 255, 255, 0.25);
        color: #ffffff;
      }
      .popout-copy-btn.copied {
        background: rgba(34, 197, 94, 0.2);
        border-color: #16a34a;
        color: #bbf7d0;
      }
      .popout-copy-btn:disabled {
        opacity: 0.45;
        cursor: not-allowed;
      }
      .popout-return-btn:hover {
        background: rgba(255, 255, 255, 0.94);
        color: #0f172a;
      }
      .popout-copy-btn:focus-visible,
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
      .popout-map-frame {
        position: relative;
        z-index: 2;
        width: 100%;
        height: 100%;
        border: 0;
        display: block;
      }
      .popout-standby {
        position: absolute;
        inset: 0;
        z-index: 1;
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
        .popout-copy-btn,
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
    heading.textContent = 'Einsatzort-Karte';

    const metaOverlay = doc.createElement('div');
    metaOverlay.className = 'popout-live';
    const mapBadge = doc.createElement('span');
    mapBadge.className = 'popout-live-badge';
    mapBadge.textContent = 'KARTE';
    const addressLabel = doc.createElement('span');
    addressLabel.className = 'popout-caller';
    metaOverlay.append(mapBadge, addressLabel);
    titleGroup.append(heading, metaOverlay);

    const controls = doc.createElement('div');
    controls.className = 'popout-controls';

    const copyBtn = doc.createElement('button');
    copyBtn.type = 'button';
    copyBtn.className = 'popout-copy-btn';
    copyBtn.textContent = 'Adresse kopieren';
    copyBtn.title = 'Einsatzadresse in Zwischenablage kopieren';
    copyBtn.setAttribute('aria-label', 'Einsatzadresse in Zwischenablage kopieren');
    copyBtn.addEventListener('click', () => this.copyPopoutAddress());

    const returnBtn = doc.createElement('button');
    returnBtn.type = 'button';
    returnBtn.className = 'popout-return-btn';
    returnBtn.textContent = 'Schließen';
    returnBtn.title = 'Karten-Fenster schließen';
    returnBtn.addEventListener('click', () => this.closeMapPopout());

    controls.append(copyBtn, returnBtn);
    topbar.append(titleGroup, controls);

    const stage = doc.createElement('div');
    stage.className = 'popout-stage';

    const iframe = doc.createElement('iframe');
    iframe.className = 'popout-map-frame';
    iframe.title = 'Einsatzort auf Google Maps';
    iframe.setAttribute('allowfullscreen', '');
    iframe.setAttribute('referrerpolicy', 'no-referrer-when-downgrade');
    iframe.addEventListener('load', () => {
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

    stage.append(iframe, standby);
    doc.body.append(topbar, stage);

    this.popoutIframeEl = iframe;
    this.popoutStandbyEl = standby;
    this.popoutStandbyTitleEl = standbyTitle;
    this.popoutStandbySubEl = standbySub;
    this.popoutHeadingEl = heading;
    this.popoutMetaEl = metaOverlay;
    this.popoutAddressEl = addressLabel;
    this.popoutCopyBtnEl = copyBtn;
    this.popoutCurrentSrc = null;
  }

  private syncPopoutContent(): void {
    if (!this.popoutWindow || this.popoutWindow.closed || !this.popoutIframeEl) {
      return;
    }

    const rawUrl = this.rawMapUrl();
    const address = this.displayAddress();
    const coords = this.formattedCoordinates();
    const tooltip = coords && address !== coords ? `${address} (${coords})` : address;

    if (this.popoutMetaEl && this.popoutAddressEl) {
      const hasLocation = rawUrl !== null;
      this.popoutMetaEl.style.display = hasLocation ? 'flex' : 'none';
      this.popoutAddressEl.textContent = address;
      this.popoutAddressEl.title = tooltip;
      if (this.popoutHeadingEl) {
        this.popoutHeadingEl.style.display = hasLocation ? 'none' : 'inline';
      }
    }

    if (this.popoutCopyBtnEl) {
      this.popoutCopyBtnEl.disabled = !rawUrl || address.trim().length === 0;
    }

    if (!rawUrl) {
      this.popoutCurrentSrc = null;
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
      this.popoutCurrentSrc = rawUrl;
      if (this.popoutStandbyTitleEl) {
        this.popoutStandbyTitleEl.textContent = 'Karte wird geladen…';
      }
      if (this.popoutStandbySubEl) {
        this.popoutStandbySubEl.textContent = 'Die Einsatzort-Karte wird aktualisiert.';
      }
      if (this.popoutStandbyEl) {
        this.popoutStandbyEl.style.display = 'flex';
      }
      this.popoutIframeEl.src = rawUrl;
    }
  }
}
