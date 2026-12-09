import { Injectable } from '@angular/core';

export const RG_POPOUT_TOKEN_NAMES = [
  '--rg-primary',
  '--rg-primary-dark',
  '--rg-primary-hover',
  '--rg-primary-soft',
  '--rg-primary-border',
  '--rg-danger',
  '--rg-danger-dark',
  '--rg-danger-soft',
  '--rg-danger-border',
  '--rg-success',
  '--rg-success-soft',
  '--rg-success-border',
  '--rg-bg',
  '--rg-surface',
  '--rg-surface-dark',
  '--rg-border',
  '--rg-border-light',
  '--rg-text',
  '--rg-text-muted',
  '--rg-radius-sm',
  '--rg-radius-md',
  '--rg-radius-pill',
  '--rg-transition-ui',
] as const;

export type PopoutIconName =
  | 'location_on'
  | 'videocam'
  | 'content_copy'
  | 'check'
  | 'my_location'
  | 'open_in_new'
  | 'close_fullscreen'
  | 'close'
  | 'volume_up'
  | 'volume_off'
  | 'mic'
  | 'mic_off'
  | 'portrait'
  | 'landscape';

const POPOUT_ICON_PATHS: Record<PopoutIconName, string> = {
  location_on:
    'M12 2C8.13 2 5 5.13 5 9c0 5.25 7 13 7 13s7-7.75 7-13c0-3.87-3.13-7-7-7zm0 9.5c-1.38 0-2.5-1.12-2.5-2.5s1.12-2.5 2.5-2.5 2.5 1.12 2.5 2.5-1.12 2.5-2.5 2.5z',
  videocam:
    'M17 10.5V7c0-.55-.45-1-1-1H4c-.55 0-1 .45-1 1v10c0 .55.45 1 1 1h12c.55 0 1-.45 1-1v-3.5l4 4v-11l-4 4z',
  content_copy:
    'M16 1H4c-1.1 0-2 .9-2 2v14h2V3h12V1zm3 4H8c-1.1 0-2 .9-2 2v14c0 1.1.9 2 2 2h11c1.1 0 2-.9 2-2V7c0-1.1-.9-2-2-2zm0 16H8V7h11v14z',
  check: 'M9 16.17L4.83 12l-1.42 1.41L9 19 21 7l-1.41-1.41z',
  my_location:
    'M12 8c-2.21 0-4 1.79-4 4s1.79 4 4 4 4-1.79 4-4-1.79-4-4-4zm8.94 3A8.994 8.994 0 0 0 13 3.06V1h-2v2.06A8.994 8.994 0 0 0 3.06 11H1v2h2.06A8.994 8.994 0 0 0 11 20.94V23h2v-2.06A8.994 8.994 0 0 0 20.94 13H23v-2h-2.06zM12 19c-3.87 0-7-3.13-7-7s3.13-7 7-7 7 3.13 7 7-3.13 7-7 7z',
  open_in_new:
    'M19 19H5V5h7V3H5c-1.11 0-2 .9-2 2v14c0 1.1.89 2 2 2h14c1.1 0 2-.9 2-2v-7h-2v7zM14 3v2h3.59l-9.83 9.83 1.41 1.41L19 6.41V10h2V3h-7z',
  close_fullscreen:
    'M22 3.41L16.71 8.7 20 12h-8V4l3.29 3.29L20.59 2 22 3.41zM3.41 22l5.29-5.29L12 20v-8H4l3.29 3.29L2 20.59 3.41 22z',
  close:
    'M19 6.41L17.59 5 12 10.59 6.41 5 5 6.41 10.59 12 5 17.59 6.41 19 12 13.41 17.59 19 19 17.59 13.41 12z',
  volume_up:
    'M3 9v6h4l5 5V4L7 9H3zm13.5 3c0-1.77-1.02-3.29-2.5-4.03v8.05c1.48-.73 2.5-2.25 2.5-4.02zM14 3.23v2.06c2.89.86 5 3.54 5 6.71s-2.11 5.85-5 6.71v2.06c4.01-.91 7-4.49 7-8.77s-2.99-7.86-7-8.77z',
  volume_off:
    'M16.5 12c0-1.77-1.02-3.29-2.5-4.03v2.21l2.45 2.45c.03-.2.05-.41.05-.63zm2.5 0c0 .94-.2 1.82-.54 2.64l1.51 1.51C20.63 14.91 21 13.5 21 12c0-4.28-2.99-7.86-7-8.77v2.06c2.89.86 5 3.54 5 6.71zM4.27 3L3 4.27 7.73 9H3v6h4l5 5v-6.73l4.25 4.25c-.67.52-1.42.93-2.25 1.18v2.06c1.38-.31 2.63-.95 3.69-1.81L19.73 21 21 19.73l-9-9L4.27 3zM12 4L9.91 6.09 12 8.18V4z',
  mic: 'M12 14c1.66 0 2.99-1.34 2.99-3L15 5c0-1.66-1.34-3-3-3S9 3.34 9 5v6c0 1.66 1.34 3 3 3zm5.3-3c0 3-2.54 5.1-5.3 5.1S6.7 14 6.7 11H5c0 3.41 2.72 6.23 6 6.72V21h2v-3.28c3.28-.48 6-3.3 6-6.72h-1.7z',
  mic_off:
    'M19 11h-1.7c0 .74-.16 1.43-.43 2.05l1.23 1.23c.56-.98.9-2.09.9-3.28zm-4.02.17c0-.06.02-.11.02-.17V5c0-1.66-1.34-3-3-3S9 3.34 9 5v.18l5.98 5.99zM4.27 3L3 4.27l6.01 6.01V11c0 1.66 1.33 3 2.99 3 .22 0 .44-.03.65-.08l1.66 1.66c-.71.33-1.5.52-2.31.52-2.76 0-5.3-2.1-5.3-5.1H5c0 3.41 2.72 6.23 6 6.72V21h2v-3.28c.91-.13 1.77-.45 2.54-.9L19.73 21 21 19.73 4.27 3z',
  portrait:
    'M17 1.01L7 1c-1.1 0-2 .9-2 2v18c0 1.1.9 2 2 2h10c1.1 0 2-.9 2-2V3c0-1.1-.9-1.99-2-1.99zM17 19H7V5h10v14z',
  landscape:
    'M1.01 7L1 17c0 1.1.9 2 2 2h18c1.1 0 2-.9 2-2V7c0-1.1-.9-2-2-2H3c-1.1 0-1.99.9-1.99 2zM19 7v10H5V7h14z',
};

export function createPopoutIcon(doc: Document, name: PopoutIconName): SVGSVGElement {
  const svgNs = 'http://www.w3.org/2000/svg';
  const svg = doc.createElementNS(svgNs, 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('width', '17');
  svg.setAttribute('height', '17');
  svg.setAttribute('fill', 'currentColor');
  svg.setAttribute('aria-hidden', 'true');
  svg.setAttribute('focusable', 'false');
  svg.classList.add('popout-icon');

  const path = doc.createElementNS(svgNs, 'path');
  path.setAttribute('d', POPOUT_ICON_PATHS[name]);
  svg.appendChild(path);
  return svg;
}

export interface PopoutWindowOptions {
  windowName: string;
  features: string;
  title: string;
  headingText: string;
  extraCss?: string;
  onClose: () => void;
  closeOnEscape?: boolean;
}

export interface PopoutWindowHandle {
  window: Window;
  document: Document;
  topbarEl: HTMLElement;
  titleGroupEl: HTMLElement;
  headingEl: HTMLHeadingElement;
  headerActionsEl: HTMLElement;
  controlsEl: HTMLElement;
  stageEl: HTMLElement;
  focus(): void;
  close(): void;
  isOpen(): boolean;
}

@Injectable({ providedIn: 'root' })
export class PopoutWindowService {
  collectTokenCss(): string {
    const computed = getComputedStyle(document.documentElement);
    const lines: string[] = [];

    for (const token of RG_POPOUT_TOKEN_NAMES) {
      const value = computed.getPropertyValue(token).trim();
      if (value) {
        lines.push(`  ${token}: ${value};`);
      }
    }

    lines.push(
      '  --rg-popout-bg: var(--rg-bg, #f4f6fa);',
      '  --rg-popout-header: var(--rg-surface, #ffffff);',
      '  --rg-popout-text: var(--rg-text, #0f172a);',
      '  --rg-popout-muted: var(--rg-text-muted, #475569);',
      '  --rg-popout-border: var(--rg-border, #cbd5e1);',
      '  --rg-popout-border-light: var(--rg-border-light, #e2e8f0);',
    );

    return `:root {\n${lines.join('\n')}\n}`;
  }

  openPopout(options: PopoutWindowOptions): PopoutWindowHandle | null {
    const popup = window.open('', options.windowName, options.features);
    if (!popup) {
      return null;
    }

    const doc = popup.document;
    doc.documentElement.lang = 'de';
    doc.head.replaceChildren();
    doc.body.replaceChildren();
    doc.title = options.title;

    const style = doc.createElement('style');
    style.textContent = `${this.collectTokenCss()}\n${this.buildSharedCss()}\n${options.extraCss ?? ''}`;
    doc.head.appendChild(style);

    const topbarEl = doc.createElement('header');
    topbarEl.className = 'popout-topbar';

    const titleGroupEl = doc.createElement('div');
    titleGroupEl.className = 'popout-header-left popout-title-group';

    const origin = typeof window !== 'undefined' ? window.location.origin : '';
    const brandLogo = doc.createElement('img');
    brandLogo.className = 'popout-brand-logo';
    brandLogo.src = `${origin}/assets/logo.png`;
    brandLogo.alt = 'RescueGuide+';
    brandLogo.addEventListener('error', () => {
      brandLogo.style.display = 'none';
      brandDivider.style.display = 'none';
    });

    const brandDivider = doc.createElement('div');
    brandDivider.className = 'popout-header-divider';
    brandDivider.setAttribute('aria-hidden', 'true');

    const headingEl = doc.createElement('h1');
    headingEl.className = 'popout-heading';
    headingEl.textContent = options.headingText;

    titleGroupEl.append(brandLogo, brandDivider, headingEl);

    const controlsEl = doc.createElement('div');
    controlsEl.className = 'popout-controls';

    const headerActionsEl = doc.createElement('div');
    headerActionsEl.className = 'popout-header-actions';

    topbarEl.append(titleGroupEl, controlsEl, headerActionsEl);

    const stageEl = doc.createElement('main');
    stageEl.className = 'popout-stage';

    doc.body.append(topbarEl, stageEl);

    let closedOnce = false;
    let pollTimer: ReturnType<typeof setInterval> | undefined;

    const cleanupListeners = () => {
      if (pollTimer !== undefined) {
        clearInterval(pollTimer);
        pollTimer = undefined;
      }
      popup.removeEventListener?.('beforeunload', onWindowClose);
      popup.removeEventListener?.('pagehide', onWindowClose);
      doc.removeEventListener?.('keydown', onKeyDown);
    };

    const finalizeClose = () => {
      if (closedOnce) return;
      closedOnce = true;
      cleanupListeners();
      options.onClose();
    };

    const onWindowClose = () => {
      finalizeClose();
    };

    const handle: PopoutWindowHandle = {
      window: popup,
      document: doc,
      topbarEl,
      titleGroupEl,
      headingEl,
      headerActionsEl,
      controlsEl,
      stageEl,
      focus: () => {
        if (!popup.closed) {
          popup.focus();
        } else {
          finalizeClose();
        }
      },
      close: () => {
        finalizeClose();
        if (!popup.closed) {
          popup.close();
        }
      },
      isOpen: () => !closedOnce && !popup.closed,
    };

    const onKeyDown = (event: KeyboardEvent) => {
      if (options.closeOnEscape !== false && event.key === 'Escape') {
        event.preventDefault();
        handle.close();
        try {
          window.focus();
        } catch {
          // Ignore focus restrictions
        }
      }
    };

    popup.addEventListener('beforeunload', onWindowClose);
    popup.addEventListener('pagehide', onWindowClose);
    if (options.closeOnEscape !== false) {
      doc.addEventListener?.('keydown', onKeyDown);
    }

    pollTimer = setInterval(() => {
      if (popup.closed) {
        finalizeClose();
      }
    }, 500);

    return handle;
  }

  private buildSharedCss(): string {
    return `
      *, *::before, *::after { box-sizing: border-box; }
      html, body {
        margin: 0;
        padding: 0;
        width: 100%;
        height: 100%;
        background: var(--rg-popout-bg);
        color: var(--rg-popout-text);
        font-family: Roboto, "Segoe UI", system-ui, sans-serif;
        overflow: hidden;
      }
      body {
        display: flex;
        flex-direction: column;
        height: 100dvh;
      }
      .sr-only {
        position: absolute;
        width: 1px;
        height: 1px;
        padding: 0;
        margin: -1px;
        overflow: hidden;
        clip: rect(0, 0, 0, 0);
        white-space: nowrap;
        border: 0;
      }
      .popout-icon {
        width: 17px;
        height: 17px;
        flex-shrink: 0;
        display: block;
      }
      .popout-topbar {
        flex-shrink: 0;
        min-height: 66px;
        padding: 10px 16px;
        background: var(--rg-popout-header);
        border-top: 3px solid var(--rg-primary, #2353a1);
        border-bottom: 1px solid oklch(0.2077 0.0398 265.75 / 0.14);
        box-shadow: 0 2px 10px rgba(35, 83, 161, 0.07);
        display: grid;
        grid-template-columns: minmax(0, 1fr) auto auto;
        align-items: center;
        column-gap: 12px;
        row-gap: 8px;
        z-index: 20;
      }
      .popout-header-left,
      .popout-title-group {
        display: flex;
        align-items: center;
        gap: 10px;
        min-width: 0;
      }
      .popout-brand-logo {
        height: 22px;
        width: auto;
        object-fit: contain;
        flex-shrink: 0;
        display: block;
      }
      .popout-header-divider {
        width: 1px;
        height: 24px;
        background: var(--rg-popout-border);
        flex-shrink: 0;
      }
      .popout-heading {
        margin: 0;
        font-size: 0.92rem;
        font-weight: 700;
        color: var(--rg-popout-text);
        white-space: nowrap;
        flex-shrink: 0;
      }
      .popout-controls {
        display: flex;
        align-items: center;
        flex-wrap: wrap;
        gap: 8px;
        min-width: 0;
      }
      .popout-controls:empty {
        display: none;
      }
      .popout-media-group {
        display: inline-flex;
        align-items: center;
        gap: 6px;
        flex-shrink: 0;
      }
      .popout-header-actions {
        display: flex;
        align-items: center;
        gap: 6px;
        flex-shrink: 0;
        border-left: 1px solid var(--rg-popout-border);
        padding-left: 12px;
      }
      .popout-controls:empty + .popout-header-actions {
        border-left: none;
        padding-left: 0;
      }
      .popout-identity-pill,
      .popout-live {
        display: inline-flex;
        align-items: center;
        gap: 8px;
        height: 44px;
        min-height: 44px;
        padding: 4px 10px 4px 6px;
        border-radius: 8px;
        background: oklch(0.988 0.004 256);
        border: 1px solid oklch(0.2077 0.0398 265.75 / 0.12);
        box-shadow: 0 1px 3px rgba(35, 83, 161, 0.04);
        min-width: 0;
        max-width: 100%;
        flex: 0 1 auto;
      }
      .popout-icon-bubble {
        width: 30px;
        height: 30px;
        border-radius: 6px;
        display: flex;
        align-items: center;
        justify-content: center;
        flex-shrink: 0;
        background: var(--rg-primary-soft, #eef4fc);
        color: var(--rg-primary, #2353a1);
      }
      .popout-icon-bubble.is-danger {
        background: var(--rg-danger-soft, #fef2f2);
        color: var(--rg-danger, #dc2626);
      }
      .popout-pill-text {
        display: flex;
        flex-direction: column;
        min-width: 0;
        line-height: 1.2;
      }
      .popout-live-badge {
        display: inline-flex;
        align-items: center;
        gap: 5px;
        background: var(--rg-primary, #2353a1);
        color: #ffffff;
        font-size: 0.72rem;
        font-weight: 800;
        letter-spacing: 0.06em;
        padding: 3px 8px;
        border-radius: var(--rg-radius-sm, 4px);
        flex-shrink: 0;
        text-transform: uppercase;
      }
      .popout-live-badge .live-pulse-dot {
        width: 6px;
        height: 6px;
        border-radius: 50%;
        background: #ffffff;
        animation: popoutLivePulse 1.4s infinite;
      }
      .popout-caller {
        color: var(--rg-popout-text);
        font-size: 0.86rem;
        font-weight: 700;
        min-width: 0;
        overflow: hidden;
        text-overflow: ellipsis;
        white-space: nowrap;
      }
      .popout-coords-chip {
        font-size: 0.76rem;
        font-weight: 600;
        color: var(--rg-primary, #2353a1);
        font-variant-numeric: tabular-nums;
        white-space: nowrap;
        overflow: hidden;
        text-overflow: ellipsis;
      }
      .popout-orient-segment {
        display: inline-flex;
        align-items: center;
        height: 36px;
        padding: 2px;
        gap: 2px;
        border-radius: 6px;
        background: oklch(0.948 0.016 256);
        border: 1px solid var(--rg-primary-border, #bfdbfe);
      }
      .popout-btn,
      .popout-copy-btn,
      .popout-return-btn {
        position: relative;
        appearance: none;
        display: inline-flex;
        align-items: center;
        justify-content: center;
        gap: 6px;
        height: 36px;
        min-height: 36px;
        padding: 0 11px;
        border-radius: 6px;
        border: 1px solid oklch(0.2077 0.0398 265.75 / 0.14);
        background: var(--rg-surface, #ffffff);
        color: var(--rg-popout-text);
        font-family: inherit;
        font-size: 0.8rem;
        font-weight: 600;
        cursor: pointer;
        text-decoration: none;
        white-space: nowrap;
        transition: var(--rg-transition-ui, background-color 150ms ease-out, color 150ms ease-out, border-color 150ms ease-out);
      }
      .popout-icon-btn {
        width: 36px;
        min-width: 36px;
        height: 36px;
        padding: 0;
      }
      .popout-icon-btn::after {
        inset: -4px;
      }
      .popout-seg-btn {
        position: relative;
        appearance: none;
        display: inline-flex;
        align-items: center;
        justify-content: center;
        gap: 5px;
        height: 30px;
        min-height: 30px;
        padding: 0 10px;
        border-radius: 4px;
        border: 1px solid transparent;
        background: transparent;
        color: #334155;
        font-family: inherit;
        font-size: 0.8rem;
        font-weight: 700;
        cursor: pointer;
        white-space: nowrap;
        transition: var(--rg-transition-ui, background-color 150ms ease-out, color 150ms ease-out, border-color 150ms ease-out);
      }
      .popout-btn::after,
      .popout-seg-btn::after,
      .popout-copy-btn::after,
      .popout-return-btn::after {
        content: '';
        position: absolute;
        inset: -4px -2px;
      }
      .popout-btn:hover:not(:disabled),
      .popout-copy-btn:hover:not(:disabled),
      .popout-seg-btn:hover:not(:disabled):not(.active) {
        background: var(--rg-primary-soft, #eef4fc);
        border-color: var(--rg-primary-border, #bfdbfe);
        color: var(--rg-primary, #2353a1);
      }
      .popout-seg-btn.active {
        background: var(--rg-primary, #2353a1);
        color: #ffffff;
        border-color: var(--rg-primary, #2353a1);
        box-shadow: 0 2px 6px rgba(35, 83, 161, 0.28);
      }
      .popout-return-btn {
        background: var(--rg-primary-soft, #eef4fc);
        border: 1px solid var(--rg-primary-border, #bfdbfe);
        color: var(--rg-primary, #2353a1);
        font-weight: 700;
      }
      .popout-return-btn:hover:not(:disabled) {
        background: oklch(0.93 0.025 256);
        border-color: var(--rg-primary-border, #bfdbfe);
        color: var(--rg-primary-dark, #1d4ed8);
      }
      .popout-btn.is-muted,
      .popout-btn.is-danger {
        background: var(--rg-danger-soft, #fef2f2);
        border-color: var(--rg-danger-border, #fecaca);
        color: var(--rg-danger-dark, #b91c1c);
      }
      .popout-btn.is-muted:hover:not(:disabled),
      .popout-btn.is-danger:hover:not(:disabled) {
        background: #fee2e2;
        border-color: var(--rg-danger, #dc2626);
        color: var(--rg-danger-dark, #b91c1c);
      }
      .popout-copy-btn.copied,
      .popout-btn.copied {
        background: var(--rg-success-soft, #ecfdf5);
        border-color: var(--rg-success-border, #bbf7d0);
        color: #15803d;
      }
      .popout-copy-btn.copy-error,
      .popout-btn.copy-error {
        background: var(--rg-danger-soft, #fef2f2);
        border-color: var(--rg-danger-border, #fecaca);
        color: var(--rg-danger-dark, #b91c1c);
      }
      .popout-btn:disabled,
      .popout-copy-btn:disabled {
        opacity: 0.48;
        cursor: not-allowed;
      }
      .popout-btn:focus-visible,
      .popout-seg-btn:focus-visible,
      .popout-copy-btn:focus-visible,
      .popout-return-btn:focus-visible {
        outline: 2px solid var(--rg-primary, #2353a1);
        outline-offset: 2px;
      }
      .popout-stage {
        flex: 1;
        min-height: 0;
        width: 100%;
        position: relative;
        display: flex;
        align-items: center;
        justify-content: center;
        background: var(--rg-popout-bg);
      }
      .popout-standby {
        position: absolute;
        inset: 0;
        z-index: 4;
        display: flex;
        flex-direction: column;
        align-items: center;
        justify-content: center;
        gap: 8px;
        color: var(--rg-popout-muted);
        text-align: center;
        padding: 24px;
        pointer-events: none;
        background: var(--rg-popout-bg);
      }
      .popout-standby strong {
        font-size: 0.92rem;
        color: var(--rg-popout-text);
      }
      .popout-standby span {
        font-size: 0.8rem;
        color: var(--rg-popout-muted);
      }
      .popout-alert-bar {
        position: absolute;
        left: 12px;
        right: 12px;
        bottom: 12px;
        z-index: 12;
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 10px;
        padding: 10px 14px;
        border-radius: var(--rg-radius-md, 8px);
        background: var(--rg-danger-dark, #b91c1c);
        border: 1px solid var(--rg-danger-border, #fecaca);
        color: #ffffff;
        font-size: 0.8rem;
        font-weight: 600;
        box-shadow: 0 8px 20px rgba(15, 23, 42, 0.22);
      }
      .popout-alert-bar[data-tone='info'],
      .popout-alert-bar[data-tone='warning'] {
        background: var(--rg-surface, #ffffff);
        border-color: var(--rg-popout-border);
        color: var(--rg-popout-text);
      }
      @keyframes popoutLivePulse {
        0%, 100% { opacity: 1; transform: scale(1); }
        50% { opacity: 0.35; transform: scale(0.8); }
      }
      @media (max-width: 680px) {
        .popout-topbar {
          grid-template-columns: minmax(0, 1fr) auto;
          padding: 8px 12px;
          gap: 8px;
        }
        .popout-header-left {
          grid-column: 1;
          grid-row: 1;
        }
        .popout-header-actions {
          grid-column: 2;
          grid-row: 1;
          border-left: none;
          padding-left: 0;
        }
        .popout-controls {
          grid-column: 1 / -1;
          grid-row: 2;
          justify-content: space-between;
          padding-top: 8px;
          border-top: 1px solid var(--rg-popout-border-light);
        }
      }
      @media (max-width: 410px) {
        .popout-brand-logo {
          height: 18px;
        }
        .popout-header-divider {
          height: 18px;
        }
        .popout-return-btn {
          width: 36px;
          padding: 0;
        }
        .popout-return-btn span {
          display: none;
        }
      }
      @media (prefers-reduced-motion: reduce) {
        .popout-btn,
        .popout-seg-btn,
        .popout-copy-btn,
        .popout-return-btn {
          transition: none;
        }
        .popout-live-badge .live-pulse-dot {
          animation: none;
        }
      }
    `;
  }
}
