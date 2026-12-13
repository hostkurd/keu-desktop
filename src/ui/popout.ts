/**
 * Dialog windows: every dialog opens as its own Windows window, like a form
 * in a Windows Forms application.
 *
 * The window is opened with window.open() on an empty page of the app
 * (public/popout.html). In the desktop app the Rust side answers that request
 * with a real window that stays linked to the main window, so the main
 * window's React tree draws the dialog into it with a portal. The dialog
 * keeps sharing the sign-in, the data cache and all app state.
 *
 * Modal dialogs are owned by the window they came from, have no taskbar
 * button and disable that window until they close. Modeless ones (big
 * managers such as Documents) are normal windows.
 */
import { invoke } from '@tauri-apps/api/core';
import { inTauri } from '../lib/api';

/** Copy the app's styles, language, direction and text size into a dialog window, and keep them in step. */
export function mirrorLook(from: Document, to: Document): () => void {
  const copyStyles = () => {
    to.head.querySelectorAll('[data-keu-look]').forEach((n) => n.remove());
    from.head.querySelectorAll('style, link[rel="stylesheet"]').forEach((n) => {
      const c = to.importNode(n, true) as HTMLElement;
      if (n instanceof from.defaultView!.HTMLLinkElement) (c as HTMLLinkElement).href = n.href;
      c.setAttribute('data-keu-look', '');
      to.head.appendChild(c);
    });
  };
  const copyRoot = () => {
    const a = from.documentElement, b = to.documentElement;
    b.lang = a.lang;
    b.dir = a.dir;
    b.className = a.className;
    b.style.cssText = a.style.cssText;
    for (const k of Object.keys(a.dataset)) b.dataset[k] = a.dataset[k];
  };
  copyStyles();
  copyRoot();
  // Settings (language, text size, theme) and new styles while the window is open.
  const rootWatch = new MutationObserver(copyRoot);
  rootWatch.observe(from.documentElement, { attributes: true });
  const headWatch = new MutationObserver(copyStyles);
  headWatch.observe(from.head, { childList: true });
  return () => { rootWatch.disconnect(); headWatch.disconnect(); };
}

export type DialogWindow = { label: string; win: Window; root: HTMLDivElement; dispose: () => void };

/** The empty same-site page a dialog window shows (public/popout.html). */
export const POP_PAGE = '/popout.html';
let nextId = 1;

/** Dialog windows that are open now. */
const openWindows = new Set<Window>();

/** The app window the user is working in: a dialog window when one has focus, else the main window. */
export function activeWindow(): Window {
  for (const w of openWindows) if (!w.closed && w.document.hasFocus()) return w;
  return window;
}

/** Wait until the new window has loaded the empty page (a few frames at most). */
function loaded(win: Window): Promise<boolean> {
  return new Promise((done) => {
    const started = Date.now();
    const check = () => {
      if (win.closed) return done(false);
      try {
        if (win.location.pathname === POP_PAGE && win.document.readyState === 'complete') return done(true);
      } catch { /* not ready yet */ }
      if (Date.now() - started > 8000) return done(false);
      setTimeout(check, 30);
    };
    check();
  });
}

/** Ask the desktop app to do something with a dialog window (title bar buttons, size, focus). */
export function windowDo(label: string, action: 'minimize' | 'maximize' | 'close' | 'focus' | 'size' | 'modal', size?: { width: number; height: number }) {
  if (!inTauri) return;
  void invoke('dialog_window_do', { label, action, width: size?.width ?? null, height: size?.height ?? null }).catch(() => {});
}

export type WindowOptions = {
  /** The window this one comes from: 'main' or another dialog window. */
  owner: { label: string; win: Window };
  modal: boolean;
  resizable: boolean;
  title: string;
  /** Inner size in CSS pixels. */
  width: number;
  height: number;
};

/**
 * Open a dialog window centred on its owner. window.open is called at once
 * (it must run while the click that opened the dialog still counts), and the
 * promise settles when the window is ready, or with null when it could not open.
 */
export async function openDialogWindow(o: WindowOptions, onGone: () => void): Promise<DialogWindow | null> {
  const label = `pop-${nextId++}${String(Date.now() % 100000).padStart(5, '0')}`;
  const ow = o.owner.win;
  const width = Math.round(o.width), height = Math.round(o.height);
  const left = Math.round(ow.screenX + Math.max(0, (ow.outerWidth - width) / 2));
  const top = Math.round(ow.screenY + Math.max(0, (ow.outerHeight - height) / 2));
  const rtl = document.documentElement.dir === 'rtl';
  const q = new URLSearchParams({ label, owner: o.owner.label, modal: o.modal ? '1' : '0', resizable: o.resizable ? '1' : '0', rtl: rtl ? '1' : '0', title: o.title });
  const win = window.open(`${POP_PAGE}?${q}`, '', `popup=yes,width=${width},height=${height},left=${left},top=${top}`);
  if (!win) return null;
  if (!(await loaded(win))) { if (!win.closed) win.close(); windowDo(label, 'close'); return null; }
  const doc = win.document;
  doc.title = o.title;
  const stopLook = mirrorLook(document, doc);
  const root = doc.createElement('div');
  root.className = 'pop-root';
  doc.body.appendChild(root);

  // The app's own right-click menus replace the browser's, except in text boxes.
  doc.addEventListener('contextmenu', (e) => {
    if (!(e.target as HTMLElement).closest?.('input, textarea, [contenteditable="true"]')) e.preventDefault();
  });

  // Alt+F4, or the main window going away, ends the dialog.
  let closing = false;
  const gone = () => { openWindows.delete(win); if (!closing) { closing = true; onGone(); } };
  win.addEventListener('pagehide', gone);
  const poll = window.setInterval(() => win.closed && gone(), 400);
  const mainGone = () => { if (!win.closed) win.close(); };
  window.addEventListener('pagehide', mainGone);

  openWindows.add(win);
  win.focus();
  windowDo(label, 'focus');
  // Only now, with the dialog about to be drawn, does a modal dialog block the window behind it.
  if (o.modal) windowDo(label, 'modal');
  return {
    label,
    win,
    root,
    dispose: () => {
      closing = true;
      openWindows.delete(win);
      window.clearInterval(poll);
      window.removeEventListener('pagehide', mainGone);
      stopLook();
      // WebView2 ignores window.close() on a window Tauri created, so the app closes it too.
      if (!win.closed) win.close();
      windowDo(label, 'close');
    },
  };
}
