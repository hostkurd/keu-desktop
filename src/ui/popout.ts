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
import { listen } from '@tauri-apps/api/event';
import { inTauri } from '../lib/api';

/** Copy the app's styles, language, direction and text size into a dialog window, and keep them in step. */
const NAV_KEYS = new Set(['Tab', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Home', 'End', 'PageUp', 'PageDown']);

/** Focus rings only while the keyboard is used (class keu-keys on the main window's html,
 *  copied to every dialog window; never "kbd", the left-to-right shortcut label style,
 *  which turned the whole app left to right after Tab, 2026-12-17).
 *  A click or a new dialog hides them again. */
export function watchKeyboard(win: Window) {
  const root = () => document.documentElement;
  win.addEventListener('keydown', (e) => { if (NAV_KEYS.has(e.key)) root().classList.add('keu-keys'); }, true);
  win.addEventListener('pointerdown', () => root().classList.remove('keu-keys'), true);
}

export function mirrorLook(from: Document, to: Document): () => void {
  const copyStyles = () => {
    to.head.querySelectorAll('[data-keu-look]').forEach((n) => n.remove());
    from.head.querySelectorAll('style, link[rel="stylesheet"]').forEach((n) => {
      let c: HTMLElement;
      const sheet = n instanceof from.defaultView!.HTMLLinkElement ? n.sheet : null;
      let rules = '';
      try { rules = sheet ? [...sheet.cssRules].map((r) => r.cssText).join('\n') : ''; } catch { rules = ''; }
      if (rules) {
        // The app's own style sheet, copied as text: applies at once, no file to load
        // (a new window waited for it and showed late or unstyled).
        c = to.createElement('style');
        c.textContent = rules;
      } else {
        c = to.importNode(n, true) as HTMLElement;
        if (n instanceof from.defaultView!.HTMLLinkElement) (c as HTMLLinkElement).href = n.href;
      }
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

export type DialogWindow = {
  label: string;
  win: Window;
  /** The inner width the dialog asked for (a reused window reports its old width for a moment). */
  width: number;
  root: HTMLDivElement;
  /** Call once the dialog is in the window: shows it (it opens hidden), focuses it, and blocks the owner when modal. */
  reveal: () => void;
  dispose: () => void;
};

/** Wait (at most 300 ms) for any style sheet that had to be copied as a file, so the window never shows unstyled. */
function stylesLoaded(doc: Document): Promise<void> {
  const links = [...doc.head.querySelectorAll<HTMLLinkElement>('link[rel="stylesheet"]')].filter((l) => !l.sheet);
  if (links.length === 0) return Promise.resolve();
  return Promise.race([
    Promise.all(links.map((l) => new Promise<void>((ok) => { l.addEventListener('load', () => ok(), { once: true }); l.addEventListener('error', () => ok(), { once: true }); }))).then(() => {}),
    new Promise<void>((ok) => setTimeout(ok, 300)),
  ]);
}

/**
 * The title bar's X (or Alt+F4) on a dialog window only asks to close, like
 * FormClosing in Windows Forms: the Rust side keeps the window open and sends
 * "dialog-close-requested". The dialog's own close runs (a form with unsaved
 * changes asks "save changes?" first, in its still-open window) and the window
 * goes only when the dialog ends. Closing first left that question with no
 * form behind it and its buttons did nothing (Khalat, 2026-12-21).
 */
const closeAsks = new Map<string, () => void>();
if (inTauri) {
  void listen<string>('dialog-close-requested', (e) => {
    const label = e.payload;
    const ask = closeAsks.get(label);
    if (!ask) { windowDo(label, 'close'); return; }
    try { ask(); } catch { windowDo(label, 'close'); }
  }).catch(() => {});
}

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
export function windowDo(label: string, action: 'minimize' | 'maximize' | 'close' | 'focus' | 'size' | 'modal' | 'show' | 'place', size?: { width: number; height: number; x?: number; y?: number; resizable?: boolean; rtl?: boolean }) {
  if (!inTauri) return;
  void invoke('dialog_window_do', { label, action, width: size?.width ?? null, height: size?.height ?? null, x: size?.x ?? null, y: size?.y ?? null, resizable: size?.resizable ?? null, rtl: size?.rtl ?? null }).catch(() => {});
}

/**
 * One hidden dialog window made ahead of time ("pre-warmed"). Making a
 * WebView2 window takes 0.2-0.4 s on an office PC; a dialog opened from the
 * main window takes this one instead and appears at once. A new spare is made
 * in the background after each use. Desktop app only.
 */
type Spare = { label: string; win: Window; rtl: boolean };
let spare: Spare | null = null;
let warming = false;

export function prewarmDialogWindow(delay = 600) {
  if (!inTauri || warming || (spare && !spare.win.closed)) return;
  warming = true;
  window.setTimeout(() => {
    // Never while a dialog is open (it would lose the focus); closing it tries again.
    if ([...openWindows].some((w) => !w.closed)) { warming = false; return; }
    const label = `pop-${nextId++}${String(Date.now() % 100000).padStart(5, '0')}`;
    const rtl = document.documentElement.dir === 'rtl';
    const q = new URLSearchParams({ label, owner: 'main', modal: '0', resizable: '0', rtl: rtl ? '1' : '0', title: 'KEU', spare: '1' });
    const win = window.open(`${POP_PAGE}?${q}`, '', 'popup=yes,width=480,height=320');
    if (!win) { warming = false; return; }
    void loaded(win).then((ok) => {
      warming = false;
      if (!ok) { if (!win.closed) win.close(); windowDo(label, 'close'); return; }
      spare = { label, win, rtl };
      // Making the window moved the keyboard focus to it: give it back to the main window.
      if (![...openWindows].some((w) => !w.closed)) window.focus();
    });
  }, delay);
}

/** Close the spare window (the main window is going away). */
function dropSpare() {
  if (spare && !spare.win.closed) { spare.win.close(); windowDo(spare.label, 'close'); }
  spare = null;
}
window.addEventListener('pagehide', dropSpare);

/**
 * The spare window, when it fits this dialog (opened from the main window).
 * A spare made before the language changed is still taken: "place" sets its
 * title bar direction. Closing it here and opening a new window in the same
 * moment froze the whole app on Windows (Khalat, 2026-12-15).
 */
function takeSpare(ownerLabel: string): Spare | null {
  const s = spare;
  if (!s || s.win.closed) { spare = null; return null; }
  if (ownerLabel !== 'main') return null;
  spare = null;
  return s;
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
  const ow = o.owner.win;
  const width = Math.round(o.width), height = Math.round(o.height);
  const left = Math.round(ow.screenX + Math.max(0, (ow.outerWidth - width) / 2));
  const top = Math.round(ow.screenY + Math.max(0, (ow.outerHeight - height) / 2));
  const ready = takeSpare(o.owner.label);
  let label: string, win: Window;
  if (ready) {
    // The pre-warmed window: give it this dialog's place, size and title.
    ({ label, win } = ready);
    windowDo(label, 'place', { width, height, x: left, y: top, resizable: o.resizable, rtl: document.documentElement.dir === 'rtl' });
  } else {
    label = `pop-${nextId++}${String(Date.now() % 100000).padStart(5, '0')}`;
    const rtl = document.documentElement.dir === 'rtl';
    const q = new URLSearchParams({ label, owner: o.owner.label, modal: o.modal ? '1' : '0', resizable: o.resizable ? '1' : '0', rtl: rtl ? '1' : '0', title: o.title });
    const opened = window.open(`${POP_PAGE}?${q}`, '', `popup=yes,width=${width},height=${height},left=${left},top=${top}`);
    if (!opened) return null;
    win = opened;
    if (!(await loaded(win))) { if (!win.closed) win.close(); windowDo(label, 'close'); return null; }
  }

  const doc = win.document;
  doc.title = o.title;
  document.documentElement.classList.remove('keu-keys');
  const stopLook = mirrorLook(document, doc);
  watchKeyboard(win);
  const root = doc.createElement('div');
  root.className = 'pop-root';
  doc.body.appendChild(root);

  // The app's own right-click menus replace the browser's, except in text boxes.
  doc.addEventListener('contextmenu', (e) => {
    if (!(e.target as HTMLElement).closest?.('input, textarea, [contenteditable="true"]')) e.preventDefault();
  });

  // The window closing in any other way (the main window going away) ends the dialog.
  let closing = false;
  const gone = () => { openWindows.delete(win); closeAsks.delete(label); if (!closing) { closing = true; onGone(); } };
  closeAsks.set(label, () => { if (!closing) onGone(); });
  win.addEventListener('pagehide', gone);
  const poll = window.setInterval(() => win.closed && gone(), 400);
  const mainGone = () => { if (!win.closed) win.close(); };
  window.addEventListener('pagehide', mainGone);

  openWindows.add(win);
  let revealed = false;
  return {
    label,
    win,
    width,
    root,
    reveal: () => {
      if (revealed) return;
      revealed = true;
      void stylesLoaded(doc).then(() => {
        if (win.closed) return;
        windowDo(label, 'show');
        win.focus();
        // Only now, with the dialog drawn, does a modal dialog block the window behind it.
        if (o.modal) windowDo(label, 'modal');
      });
    },
    dispose: () => {
      closing = true;
      openWindows.delete(win);
      closeAsks.delete(label);
      window.clearInterval(poll);
      window.removeEventListener('pagehide', mainGone);
      stopLook();
      // WebView2 ignores window.close() on a window Tauri created, so the app closes it too.
      if (!win.closed) win.close();
      windowDo(label, 'close');
      // Belt and braces: if the window is somehow still there, ask once more.
      window.setTimeout(() => { if (!win.closed) windowDo(label, 'close'); }, 400);
      // The next spare is made only once no dialog is open: making a window takes the
      // keyboard focus, which an open dialog must keep.
      prewarmDialogWindow(700);
    },
  };
}
