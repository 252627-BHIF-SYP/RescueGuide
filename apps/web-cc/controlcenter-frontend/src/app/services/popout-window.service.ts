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
  | 'videocam_off'
  | 'hearing'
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
  | 'landscape'
  | 'rotate_right'
  | 'fullscreen'
  | 'fullscreen_exit'
  | 'warning'
  | 'phone_in_talk'
  | 'call'
  | 'refresh';

const ROBOTO_FONT_STYLESHEET =
  'https://fonts.googleapis.com/css2?family=Roboto:wght@300;400;500;700;900&display=swap';

const POPOUT_ICON_PATHS: Record<PopoutIconName, string> = {
  location_on:
    'M12 2C8.13 2 5 5.13 5 9c0 5.25 7 13 7 13s7-7.75 7-13c0-3.87-3.13-7-7-7zm0 9.5c-1.38 0-2.5-1.12-2.5-2.5s1.12-2.5 2.5-2.5 2.5 1.12 2.5 2.5-1.12 2.5-2.5 2.5z',
  videocam:
    'M17 10.5V7c0-.55-.45-1-1-1H4c-.55 0-1 .45-1 1v10c0 .55.45 1 1 1h12c.55 0 1-.45 1-1v-3.5l4 4v-11l-4 4z',
  videocam_off:
    'M21 6.5l-4 4V7c0-.55-.45-1-1-1H9.82L21 17.18V6.5zM3.27 2L2 3.27 4.73 6H4c-.55 0-1 .45-1 1v10c0 .55.45 1 1 1h12c.21 0 .39-.08.54-.18L19.73 21 21 19.73 3.27 2z',
  hearing:
    'M17 20c-.29 0-.56-.06-.76-.15-.71-.37-1.21-.88-1.71-2.38-.51-1.56-1.47-2.29-2.39-3-.79-.61-1.61-1.24-2.32-2.53C9.29 10.98 9 9.93 9 9c0-2.8 2.2-5 5-5s5 2.2 5 5h2c0-3.93-3.07-7-7-7S7 5.07 7 9c0 1.26.38 2.65 1.07 3.9.91 1.65 1.98 2.48 2.85 3.15.81.62 1.39 1.07 1.71 2.05.6 1.82 1.37 2.84 2.73 3.55.51.23 1.07.35 1.64.35 2.21 0 4-1.79 4-4h-2c0 1.1-.9 2-2 2zM7.64 2.64L6.22 1.22C4.23 3.21 3 5.96 3 9s1.23 5.79 3.22 7.78l1.41-1.41C6.01 13.74 5 11.49 5 9s1.01-4.74 2.64-6.36zM11.5 9c0 1.38 1.12 2.5 2.5 2.5s2.5-1.12 2.5-2.5-1.12-2.5-2.5-2.5-2.5 1.12-2.5 2.5z',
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
  rotate_right:
    'M15.55 5.55L11 1v3.07C7.06 4.56 4 7.92 4 12s3.05 7.44 7 7.93v-2.02c-2.84-.48-5-2.94-5-5.91s2.16-5.43 5-5.91V10l4.55-4.45zM19.93 11c-.17-1.39-.72-2.73-1.62-3.89l-1.42 1.42c.54.75.88 1.6 1.02 2.47h2.02zM13 17.9v2.02c1.39-.17 2.74-.71 3.9-1.61l-1.44-1.44c-.75.54-1.59.89-2.46 1.03zm3.89-2.42l1.42 1.41c.9-1.16 1.45-2.5 1.62-3.89h-2.02c-.14.87-.48 1.72-1.02 2.48z',
  fullscreen:
    'M7 14H5v5h5v-2H7v-3zm-2-4h2V7h3V5H5v5zm12 7h-3v2h5v-5h-2v3zM14 5v2h3v3h2V5h-5z',
  fullscreen_exit:
    'M5 16h3v3h2v-5H5v2zm3-8H5v2h5V5H8v3zm6 11h2v-3h3v-2h-5v5zm2-11V5h-2v5h5V8h-3z',
  warning: 'M1 21h22L12 2 1 21zm12-3h-2v-2h2v2zm0-4h-2v-4h2v4z',
  phone_in_talk:
    'M20 15.5c-1.25 0-2.45-.2-3.57-.57-.35-.11-.74-.03-1.02.24l-2.2 2.2c-2.83-1.44-5.15-3.75-6.59-6.59l2.2-2.21c.28-.26.36-.65.25-1C8.7 6.45 8.5 5.25 8.5 4c0-.55-.45-1-1-1H4c-.55 0-1 .45-1 1 0 9.39 7.61 17 17 17 .55 0 1-.45 1-1v-3.5c0-.55-.45-1-1-1zM19 12h2c0-4.97-4.03-9-9-9v2c3.87 0 7 3.13 7 7zm-4 0h2c0-2.76-2.24-5-5-5v2c1.66 0 3 1.34 3 3z',
  call: 'M20.01 15.38c-1.23 0-2.42-.2-3.53-.56-.35-.12-.74-.03-1.01.24l-1.57 1.97c-2.83-1.35-5.48-3.9-6.89-6.83l1.95-1.66c.27-.28.35-.67.24-1.02-.37-1.11-.56-2.3-.56-3.53 0-.54-.45-.99-.99-.99H4.19C3.65 3 3 3.24 3 3.99 3 13.28 10.73 21 20.01 21c.71 0 .99-.63.99-1.18v-3.45c0-.54-.45-.99-.99-.99z',
  refresh:
    'M17.65 6.35A7.958 7.958 0 0 0 12 4c-4.42 0-7.99 3.58-7.99 8s3.57 8 7.99 8c3.73 0 6.84-2.55 7.73-6h-2.08A5.99 5.99 0 0 1 12 18c-3.31 0-6-2.69-6-6s2.69-6 6-6c1.66 0 3.14.69 4.22 1.78L13 11h7V4l-2.35 2.35z',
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
  shellUrl?: string;
  showBrandLogo?: boolean;
  compactHeader?: boolean;
  onReady?: (handle: PopoutWindowHandle) => void;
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

interface PopoutReadyHost {
  __rgPopoutReadyCallbacks?: Record<string, (win: Window) => void>;
  __rgPopoutReady?: (name: string, win: Window) => void;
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

  private ensureRobotoFontLink(doc: Document): void {
    const hasRobotoLink = Array.from(doc.head.querySelectorAll('link[rel="stylesheet"]')).some((el) =>
      (el.getAttribute('href') ?? '').includes('Roboto'),
    );
    if (hasRobotoLink) {
      return;
    }

    const parentLink =
      typeof document !== 'undefined'
        ? Array.from(document.head.querySelectorAll('link[rel="stylesheet"]')).find((el) =>
            (el.getAttribute('href') ?? '').includes('Roboto'),
          )
        : undefined;

    const link = doc.createElement('link');
    link.rel = 'stylesheet';
    link.href = parentLink?.getAttribute('href') || ROBOTO_FONT_STYLESHEET;
    doc.head.appendChild(link);
  }

  openPopout(options: PopoutWindowOptions): PopoutWindowHandle | null {
    const host = (typeof window !== 'undefined' ? window : {}) as unknown as PopoutReadyHost;
    let readyCallback: ((win: Window) => void) | undefined;

    if (options.shellUrl) {
      host.__rgPopoutReadyCallbacks = host.__rgPopoutReadyCallbacks ?? {};
      if (!host.__rgPopoutReady) {
        host.__rgPopoutReady = (name: string, win: Window) => {
          const cb = host.__rgPopoutReadyCallbacks?.[name];
          if (cb) {
            delete host.__rgPopoutReadyCallbacks?.[name];
            cb(win);
          }
        };
      }
    }

    const unregisterReady = () => {
      if (
        readyCallback &&
        host.__rgPopoutReadyCallbacks &&
        host.__rgPopoutReadyCallbacks[options.windowName] === readyCallback
      ) {
        delete host.__rgPopoutReadyCallbacks[options.windowName];
      }
      readyCallback = undefined;
    };

    const tempDoc = typeof document !== 'undefined' ? document : undefined;
    const makePlaceholderEl = <T extends HTMLElement>(tag: string): T =>
      (tempDoc?.createElement(tag) ?? ({} as T)) as T;

    let activeDoc: Document | null = null;
    let closedOnce = false;
    let readyOnce = false;
    let pollTimer: ReturnType<typeof setInterval> | undefined;
    let readyFallbackTimer: ReturnType<typeof setTimeout> | undefined;
    let popupRef: Window | null = null;

    const onWindowClose = () => {
      finalizeClose();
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

    const cleanupListeners = () => {
      unregisterReady();
      if (readyFallbackTimer !== undefined) {
        clearTimeout(readyFallbackTimer);
        readyFallbackTimer = undefined;
      }
      if (pollTimer !== undefined) {
        clearInterval(pollTimer);
        pollTimer = undefined;
      }
      popupRef?.removeEventListener?.('beforeunload', onWindowClose);
      popupRef?.removeEventListener?.('pagehide', onWindowClose);
      activeDoc?.removeEventListener?.('keydown', onKeyDown);
    };

    const finalizeClose = () => {
      if (closedOnce) return;
      closedOnce = true;
      cleanupListeners();
      options.onClose();
    };

    const handle: PopoutWindowHandle = {
      window: null as unknown as Window,
      document: null as unknown as Document,
      topbarEl: makePlaceholderEl<HTMLElement>('header'),
      titleGroupEl: makePlaceholderEl<HTMLElement>('div'),
      headingEl: makePlaceholderEl<HTMLHeadingElement>('h1'),
      headerActionsEl: makePlaceholderEl<HTMLElement>('div'),
      controlsEl: makePlaceholderEl<HTMLElement>('div'),
      stageEl: makePlaceholderEl<HTMLElement>('main'),
      focus: () => {
        if (!popupRef) return;
        if (!popupRef.closed) {
          popupRef.focus();
        } else {
          finalizeClose();
        }
      },
      close: () => {
        finalizeClose();
        if (popupRef && !popupRef.closed) {
          popupRef.close();
        }
      },
      isOpen: () => popupRef !== null && !closedOnce && !popupRef.closed,
    };

    const initializeDocument = (targetDoc: Document) => {
      if (activeDoc && activeDoc !== targetDoc) {
        activeDoc.removeEventListener?.('keydown', onKeyDown);
      }
      activeDoc = targetDoc;
      targetDoc.documentElement.lang = 'de';
      targetDoc.title = options.title;
      this.ensureRobotoFontLink(targetDoc);

      targetDoc.head
        .querySelectorAll('style[data-rg-popout-style]')
        .forEach((node) => node.remove());
      const style = targetDoc.createElement('style');
      style.setAttribute('data-rg-popout-style', 'true');
      style.textContent = `${this.collectTokenCss()}\n${this.buildSharedCss()}\n${options.extraCss ?? ''}`;
      targetDoc.head.appendChild(style);

      targetDoc.body.replaceChildren();

      const topbarEl = targetDoc.createElement('header');
      topbarEl.className = options.compactHeader
        ? 'popout-topbar is-compact'
        : 'popout-topbar';

      const titleGroupEl = targetDoc.createElement('div');
      titleGroupEl.className = 'popout-header-left popout-title-group';

      if (options.showBrandLogo !== false) {
        const origin = typeof window !== 'undefined' ? window.location.origin : '';
        const brandLogo = targetDoc.createElement('img');
        brandLogo.className = 'popout-brand-logo';
        brandLogo.src = `${origin}/assets/logo.png`;
        brandLogo.alt = 'RescueGuide+';

        const brandDivider = targetDoc.createElement('div');
        brandDivider.className = 'popout-header-divider';
        brandDivider.setAttribute('aria-hidden', 'true');

        brandLogo.addEventListener('error', () => {
          brandLogo.style.display = 'none';
          brandDivider.style.display = 'none';
        });

        titleGroupEl.append(brandLogo, brandDivider);
      }

      const headingEl = targetDoc.createElement('h1');
      headingEl.className = 'popout-heading';
      headingEl.textContent = options.headingText;
      titleGroupEl.appendChild(headingEl);

      const controlsEl = targetDoc.createElement('div');
      controlsEl.className = 'popout-controls';

      const headerActionsEl = targetDoc.createElement('div');
      headerActionsEl.className = 'popout-header-actions';

      topbarEl.append(titleGroupEl, controlsEl, headerActionsEl);

      const stageEl = targetDoc.createElement('main');
      stageEl.className = 'popout-stage';

      targetDoc.body.append(topbarEl, stageEl);

      handle.document = targetDoc;
      handle.topbarEl = topbarEl;
      handle.titleGroupEl = titleGroupEl;
      handle.headingEl = headingEl;
      handle.headerActionsEl = headerActionsEl;
      handle.controlsEl = controlsEl;
      handle.stageEl = stageEl;

      popupRef?.removeEventListener?.('beforeunload', onWindowClose);
      popupRef?.removeEventListener?.('pagehide', onWindowClose);
      popupRef?.addEventListener('beforeunload', onWindowClose);
      popupRef?.addEventListener('pagehide', onWindowClose);
      if (options.closeOnEscape !== false) {
        targetDoc.addEventListener?.('keydown', onKeyDown);
      }
    };

    const completeReady = (readyWin?: Window) => {
      if (readyOnce || closedOnce) return;
      if (!popupRef || popupRef.closed) {
        finalizeClose();
        return;
      }
      readyOnce = true;
      unregisterReady();
      if (readyFallbackTimer !== undefined) {
        clearTimeout(readyFallbackTimer);
        readyFallbackTimer = undefined;
      }
      const targetDoc = readyWin?.document ?? popupRef.document;
      initializeDocument(targetDoc);
      options.onReady?.(handle);
    };

    if (options.shellUrl && host.__rgPopoutReadyCallbacks) {
      readyCallback = (readyWin: Window) => completeReady(readyWin);
      host.__rgPopoutReadyCallbacks[options.windowName] = readyCallback;
    }

    const popup = window.open(options.shellUrl ?? '', options.windowName, options.features);
    if (!popup) {
      unregisterReady();
      return null;
    }

    popupRef = popup;
    handle.window = popup;
    handle.document = popup.document;

    let currentHref = '';
    try {
      currentHref = popup.location?.href ?? '';
    } catch {
      currentHref = '';
    }
    const willNavigateAsync = Boolean(options.shellUrl && currentHref === 'about:blank');

    if (willNavigateAsync) {
      readyFallbackTimer = setTimeout(() => {
        completeReady();
      }, 600);
    } else {
      completeReady(popup);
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
      .popout-topbar.is-compact {
        display: flex;
        align-items: center;
        justify-content: space-between;
        flex-wrap: nowrap;
        min-height: 48px;
        padding: 6px 10px;
        gap: 8px;
      }
      .popout-header-left,
      .popout-title-group {
        display: flex;
        align-items: center;
        gap: 10px;
        min-width: 0;
      }
      .popout-topbar.is-compact .popout-header-left {
        flex: 1 1 auto;
        min-width: 0;
        gap: 8px;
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
      .popout-topbar.is-compact .popout-controls {
        flex: 0 0 auto;
        flex-wrap: nowrap;
        gap: 8px;
      }
      .popout-controls:empty {
        display: none;
      }
      .popout-media-group,
      .popout-tools-group {
        display: inline-flex;
        align-items: center;
        gap: 8px;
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
      .popout-topbar.is-compact .popout-header-actions {
        padding-left: 8px;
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
      .popout-btn::after,
      .popout-seg-btn::after,
      .popout-copy-btn::after,
      .popout-return-btn::after {
        content: '';
        position: absolute;
        inset: -4px -2px;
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
      .popout-btn:hover:not(:disabled),
      .popout-copy-btn:hover:not(:disabled),
      .popout-seg-btn:hover:not(:disabled):not(.active) {
        background: var(--rg-primary-soft, #eef4fc);
        border-color: var(--rg-primary-border, #bfdbfe);
        color: var(--rg-primary, #2353a1);
      }
      .popout-btn.is-active,
      .popout-seg-btn.active {
        background: var(--rg-primary-soft, #eef4fc);
        color: var(--rg-primary, #2353a1);
        border-color: var(--rg-primary-border, #bfdbfe);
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
      .popout-btn.is-warning {
        background: #fef3c7;
        border-color: #f59e0b;
        color: #92400e;
      }
      .popout-btn.is-warning:hover:not(:disabled) {
        background: #fde68a;
        border-color: #d97706;
        color: #78350f;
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
        flex-wrap: wrap;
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
      .popout-bottom-stack .popout-alert-bar {
        position: static;
        width: 100%;
      }
      .popout-alert-bar[data-tone='info'] {
        background: #eff6ff;
        border-color: #93c5fd;
        color: #1e3a8a;
      }
      .popout-alert-bar[data-tone='warning'] {
        background: #fef3c7;
        border-color: #f59e0b;
        color: #78350f;
      }
      @keyframes popoutLivePulse {
        0%, 100% { opacity: 1; transform: scale(1); }
        50% { opacity: 0.35; transform: scale(0.8); }
      }
      @media (max-width: 680px) {
        .popout-topbar:not(.is-compact) {
          grid-template-columns: minmax(0, 1fr) auto;
          padding: 8px 12px;
          gap: 8px;
        }
        .popout-topbar:not(.is-compact) .popout-header-left {
          grid-column: 1;
          grid-row: 1;
        }
        .popout-topbar:not(.is-compact) .popout-header-actions {
          grid-column: 2;
          grid-row: 1;
          border-left: none;
          padding-left: 0;
        }
        .popout-topbar:not(.is-compact) .popout-controls {
          grid-column: 1 / -1;
          grid-row: 2;
          justify-content: space-between;
          padding-top: 8px;
          border-top: 1px solid var(--rg-popout-border-light);
        }
      }
      @media (max-width: 420px) {
        .popout-brand-logo {
          height: 18px;
        }
        .popout-header-divider {
          height: 18px;
        }
        .popout-return-btn {
          width: 36px;
          min-width: 36px;
          padding: 0;
        }
        .popout-return-btn span {
          display: none;
        }
      }
      @media (max-width: 340px) {
        .popout-topbar.is-compact {
          padding: 6px;
          gap: 4px;
        }
        .popout-topbar.is-compact .popout-controls,
        .popout-topbar.is-compact .popout-media-group,
        .popout-topbar.is-compact .popout-tools-group {
          gap: 6px;
        }
        .popout-topbar.is-compact .popout-header-actions {
          padding-left: 6px;
        }
      }
      @media (forced-colors: active) {
        .popout-btn,
        .popout-seg-btn,
        .popout-copy-btn,
        .popout-return-btn,
        .popout-alert-bar,
        .popout-live-badge {
          border: 1px solid ButtonText;
          forced-color-adjust: auto;
        }
        .popout-btn:focus-visible,
        .popout-seg-btn:focus-visible,
        .popout-copy-btn:focus-visible,
        .popout-return-btn:focus-visible {
          outline: 2px solid Highlight;
          outline-offset: 2px;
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
