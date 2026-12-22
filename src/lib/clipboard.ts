/**
 * Robust cross-browser clipboard copy utility with fallback.
 * Uses Clipboard API where supported and falls back to select-and-copy with a temporary textarea.
 * Never rejects or throws unhandled errors.
 */
export async function copyTextToClipboard(text: string): Promise<boolean> {
  if (typeof window === "undefined" || typeof document === "undefined") return false;

  // 1. Primary: Modern Clipboard API
  try {
    if (navigator.clipboard && typeof navigator.clipboard.writeText === "function") {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    // Fall through to legacy textarea strategy
  }

  // 2. Fallback: Off-screen readonly textarea with document.execCommand('copy')
  let textArea: HTMLTextAreaElement | null = null;
  try {
    textArea = document.createElement("textarea");
    textArea.value = text;
    textArea.style.position = "fixed";
    textArea.style.top = "0";
    textArea.style.left = "-9999px";
    textArea.style.opacity = "0";
    textArea.setAttribute("readonly", "");
    document.body.appendChild(textArea);
    textArea.select();
    textArea.setSelectionRange(0, text.length);
    return document.execCommand("copy");
  } catch {
    return false;
  } finally {
    if (textArea && textArea.parentNode) {
      try {
        textArea.parentNode.removeChild(textArea);
      } catch {
        // Ignore DOM removal errors
      }
    }
  }
}

/** Backwards-compatible alias for copyTextToClipboard. */
export const copyToClipboard = copyTextToClipboard;
