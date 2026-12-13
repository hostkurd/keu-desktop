import { activeWindow } from '../ui/popout';

/**
 * Copies text. The browser only lets the focused window write to the clipboard, so this
 * writes through the dialog window the user is in (Copy link in Documents failed with
 * "Document is not focused"), with the old copy command as a fallback.
 */
export async function copyText(text: string): Promise<void> {
  const win = activeWindow();
  try {
    await win.navigator.clipboard.writeText(text);
  } catch {
    const doc = win.document;
    const box = doc.createElement('textarea');
    box.value = text;
    box.style.cssText = 'position:fixed;opacity:0;pointer-events:none';
    doc.body.appendChild(box);
    box.select();
    const ok = doc.execCommand('copy');
    box.remove();
    if (!ok) throw new Error('Copy failed');
  }
}
