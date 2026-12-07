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
      '  --rg-popout-bg: var(--rg-surface-dark, #0f172a);',
      '  --rg-popout-topbar: color-mix(in oklch, var(--rg-surface-dark, #0f172a) 88%, white 12%);',
      '  --rg-popout-text: #f8fafc;',
      '  --rg-popout-muted: #cbd5e1;',
      '  --rg-popout-subtle: #94a3b8;',
      '  --rg-popout-border: rgba(255, 255, 255, 0.16);',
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
    titleGroupEl.className = 'popout-title-group';

    const headingEl = doc.createElement('h1');
    headingEl.className = 'popout-heading';
    headingEl.textContent = options.headingText;
    titleGroupEl.appendChild(headingEl);

    const controlsEl = doc.createElement('div');
    controlsEl.className = 'popout-controls';

    topbarEl.append(titleGroupEl, controlsEl);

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
      .popout-topbar {
        flex-shrink: 0;
        min-height: 52px;
        padding: 6px 12px;
        background: var(--rg-popout-topbar);
        border-bottom: 1px solid var(--rg-popout-border);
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
        flex: 1 1 auto;
      }
      .popout-heading {
        margin: 0;
        font-size: 0.88rem;
        font-weight: 700;
        color: var(--rg-popout-text);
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
      .popout-caller {
        color: var(--rg-popout-muted);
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
        flex-wrap: wrap;
      }
      .popout-btn,
      .popout-seg-btn,
      .popout-copy-btn,
      .popout-return-btn {
        position: relative;
        appearance: none;
        display: inline-flex;
        align-items: center;
        justify-content: center;
        gap: 5px;
        border: 1px solid var(--rg-popout-border);
        background: rgba(255, 255, 255, 0.06);
        color: var(--rg-popout-text);
        font-family: inherit;
        font-size: 0.76rem;
        font-weight: 600;
        min-height: 36px;
        padding: 6px 12px;
        border-radius: var(--rg-radius-sm, 4px);
        cursor: pointer;
        text-decoration: none;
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
      .popout-seg-btn:hover:not(:disabled),
      .popout-copy-btn:hover:not(:disabled) {
        background: var(--rg-primary, #2353a1);
        border-color: rgba(255, 255, 255, 0.25);
        color: #ffffff;
      }
      .popout-seg-btn {
        border-color: transparent;
        background: transparent;
        color: var(--rg-popout-muted);
      }
      .popout-seg-btn.active {
        background: var(--rg-primary, #2353a1);
        color: #ffffff;
        border-color: rgba(255, 255, 255, 0.25);
      }
      .popout-btn.is-muted,
      .popout-btn.is-danger {
        background: rgba(220, 38, 38, 0.22);
        border-color: var(--rg-danger, #dc2626);
        color: #fecaca;
      }
      .popout-copy-btn.copied,
      .popout-btn.copied {
        background: rgba(34, 197, 94, 0.2);
        border-color: var(--rg-success, #16a34a);
        color: #bbf7d0;
      }
      .popout-copy-btn.copy-error,
      .popout-btn.copy-error {
        background: rgba(220, 38, 38, 0.22);
        border-color: var(--rg-danger, #dc2626);
        color: #fecaca;
      }
      .popout-btn:disabled,
      .popout-copy-btn:disabled {
        opacity: 0.45;
        cursor: not-allowed;
      }
      .popout-return-btn:hover {
        background: rgba(255, 255, 255, 0.94);
        color: #0f172a;
      }
      .popout-btn:focus-visible,
      .popout-seg-btn:focus-visible,
      .popout-copy-btn:focus-visible,
      .popout-return-btn:focus-visible {
        outline: 2px solid #ffffff;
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
        color: var(--rg-popout-subtle);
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
        background: rgba(153, 27, 27, 0.94);
        border: 1px solid rgba(254, 202, 202, 0.4);
        color: #ffffff;
        font-size: 0.8rem;
        font-weight: 600;
      }
      .popout-alert-bar[data-tone='info'],
      .popout-alert-bar[data-tone='warning'] {
        background: rgba(30, 41, 59, 0.94);
        border-color: rgba(148, 163, 184, 0.45);
      }
      @media (prefers-reduced-motion: reduce) {
        .popout-btn,
        .popout-seg-btn,
        .popout-copy-btn,
        .popout-return-btn {
          transition: none;
        }
      }
    `;
  }
}
