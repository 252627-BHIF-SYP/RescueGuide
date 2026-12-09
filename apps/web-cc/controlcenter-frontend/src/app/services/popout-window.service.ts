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
      '  --rg-popout-toolbar: var(--rg-bg, #f4f6fa);',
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

    const topbarMainEl = doc.createElement('div');
    topbarMainEl.className = 'popout-topbar-main';

    const titleGroupEl = doc.createElement('div');
    titleGroupEl.className = 'popout-title-group';

    const headingEl = doc.createElement('h1');
    headingEl.className = 'popout-heading';
    headingEl.textContent = options.headingText;
    titleGroupEl.appendChild(headingEl);

    const headerActionsEl = doc.createElement('div');
    headerActionsEl.className = 'popout-header-actions';

    topbarMainEl.append(titleGroupEl, headerActionsEl);

    const controlsEl = doc.createElement('div');
    controlsEl.className = 'popout-topbar-toolbar popout-controls';

    topbarEl.append(topbarMainEl, controlsEl);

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
      .popout-topbar {
        flex-shrink: 0;
        display: flex;
        flex-direction: column;
        padding: 0;
        height: auto;
        background: var(--rg-popout-header);
        border-top: 3px solid var(--rg-primary, #2353a1);
        border-bottom: 1px solid var(--rg-popout-border);
        box-shadow: 0 2px 8px rgba(35, 83, 161, 0.06);
      }
      .popout-topbar-main {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 10px;
        padding: 8px 12px;
        min-height: 48px;
      }
      .popout-title-group {
        display: flex;
        align-items: center;
        gap: 8px;
        min-width: 0;
        flex: 1 1 auto;
        overflow: hidden;
      }
      .popout-heading {
        margin: 0;
        font-size: 0.9rem;
        font-weight: 700;
        color: var(--rg-popout-text);
        white-space: nowrap;
        flex-shrink: 0;
      }
      .popout-header-actions {
        display: flex;
        align-items: center;
        gap: 8px;
        flex-shrink: 0;
      }
      .popout-live {
        display: flex;
        align-items: center;
        gap: 8px;
        min-width: 0;
        flex: 1 1 auto;
        overflow: hidden;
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
        color: var(--rg-popout-text);
        font-size: 0.88rem;
        font-weight: 700;
        min-width: 0;
        flex: 0 1 auto;
        overflow: hidden;
        text-overflow: ellipsis;
        white-space: nowrap;
      }
      .popout-topbar-toolbar,
      .popout-controls {
        display: flex;
        align-items: center;
        flex-wrap: wrap;
        gap: 6px;
        padding: 6px 12px;
        background: var(--rg-popout-toolbar);
        border-top: 1px solid var(--rg-popout-border-light);
      }
      .popout-topbar-toolbar:empty {
        display: none;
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
        background: var(--rg-surface, #ffffff);
        color: var(--rg-popout-text);
        font-family: inherit;
        font-size: 0.76rem;
        font-weight: 600;
        min-height: 36px;
        padding: 6px 12px;
        border-radius: var(--rg-radius-sm, 4px);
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
      .popout-btn:hover:not(:disabled),
      .popout-seg-btn:hover:not(:disabled),
      .popout-copy-btn:hover:not(:disabled),
      .popout-return-btn:hover:not(:disabled) {
        background: var(--rg-primary-soft, #eef4fc);
        border-color: var(--rg-primary-border, #bfdbfe);
        color: var(--rg-primary, #2353a1);
      }
      .popout-seg-btn {
        border-color: transparent;
        background: transparent;
        color: var(--rg-popout-muted);
      }
      .popout-seg-btn.active {
        background: var(--rg-primary, #2353a1);
        color: #ffffff;
        border-color: var(--rg-primary, #2353a1);
      }
      .popout-btn.is-muted,
      .popout-btn.is-danger {
        background: var(--rg-danger-soft, #fef2f2);
        border-color: var(--rg-danger-border, #fecaca);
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
        opacity: 0.45;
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
