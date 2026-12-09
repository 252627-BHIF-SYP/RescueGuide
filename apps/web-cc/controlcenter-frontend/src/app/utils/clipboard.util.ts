export interface CopyTextCallbacks {
  onSuccess: () => void;
  onError: () => void;
  targetDoc?: Document;
  targetWin?: Window | null;
}

export function execCommandCopyFallback(text: string, targetDoc: Document = document): boolean {
  if (!targetDoc.body) {
    return false;
  }

  const textarea = targetDoc.createElement('textarea');
  textarea.value = text;
  textarea.setAttribute('readonly', '');
  textarea.style.position = 'fixed';
  textarea.style.top = '-9999px';
  textarea.style.left = '-9999px';
  textarea.style.opacity = '0';

  const previousFocus = targetDoc.activeElement as HTMLElement | null;
  targetDoc.body.appendChild(textarea);

  try {
    textarea.focus();
    textarea.select();
    textarea.setSelectionRange(0, text.length);
    return targetDoc.execCommand?.('copy') === true;
  } catch {
    return false;
  } finally {
    textarea.remove();
    if (previousFocus && previousFocus.isConnected && typeof previousFocus.focus === 'function') {
      try {
        previousFocus.focus();
      } catch {
        // Ignore focus restoration errors
      }
    }
  }
}

export function selectElementText(
  el: HTMLElement | null | undefined,
  targetDoc: Document = document,
  targetWin: Window | null = targetDoc.defaultView,
): void {
  if (!el || !targetDoc.createRange) {
    return;
  }

  try {
    const selection = targetWin?.getSelection?.() ?? targetDoc.getSelection?.();
    if (!selection) {
      return;
    }
    const range = targetDoc.createRange();
    range.selectNodeContents(el);
    selection.removeAllRanges();
    selection.addRange(range);
  } catch {
    // Ignore selection errors in restricted environments
  }
}

export function copyTextVerified(text: string, callbacks: CopyTextCallbacks): void {
  const targetDoc = callbacks.targetDoc ?? document;
  const targetWin = callbacks.targetWin ?? targetDoc.defaultView;
  const clipboard = targetWin?.navigator?.clipboard ?? navigator.clipboard;

  if (clipboard?.writeText) {
    clipboard.writeText(text).then(
      () => callbacks.onSuccess(),
      () => {
        if (execCommandCopyFallback(text, targetDoc)) {
          callbacks.onSuccess();
        } else {
          callbacks.onError();
        }
      },
    );
    return;
  }

  if (execCommandCopyFallback(text, targetDoc)) {
    callbacks.onSuccess();
  } else {
    callbacks.onError();
  }
}
