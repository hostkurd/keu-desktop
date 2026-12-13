/**
 * Pop-out windows: a dialog can move into its own Windows window.
 *
 * The new window is opened with window.open() on an empty page of the app (public/popout.html). In the desktop
 * app the Rust side answers that request with a real Tauri window (native
 * title bar, own taskbar button) that stays linked to the main window, so
 * the main window's React tree can render into it with a portal. The dialog
 * therefore keeps sharing the sign-in, the data cache and all app state: it
 * is the same dialog, only shown somewhere else.
 */

/** Copy the app's styles, language, direction and text size into a pop-out window, and keep them in step. */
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
    to.body.className = from.body.className.replace(/\bdragging\b/, '');
    to.body.dir = from.body.dir;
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

export type PopWindow = { win: Window; root: HTMLDivElement; dispose: () => void };

/** The empty same-site page a pop-out window shows (public/popout.html). */
export const POP_PAGE = '/popout.html';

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

/** Open a pop-out window at a screen rectangle (CSS pixels of the main window). */
export async function openPopWindow(rect: { left: number; top: number; width: number; height: number }, title: string, onGone: () => void): Promise<PopWindow | null> {
  const left = Math.round(window.screenX + rect.left);
  const top = Math.round(window.screenY + rect.top);
  const win = window.open(POP_PAGE, '', `popup=yes,width=${Math.round(rect.width)},height=${Math.round(rect.height)},left=${left},top=${top}`);
  if (!win) return null;
  if (!(await loaded(win))) { if (!win.closed) win.close(); return null; }
  const doc = win.document;
  doc.title = title;
  const stopLook = mirrorLook(document, doc);
  const root = doc.createElement('div');
  root.className = 'pop-root';
  doc.body.appendChild(root);

  // The app's own right-click menus replace the browser's, except in text boxes.
  doc.addEventListener('contextmenu', (e) => {
    if (!(e.target as HTMLElement).closest?.('input, textarea, [contenteditable="true"]')) e.preventDefault();
  });

  // The window's own ✕, or the main window going away, ends the dialog.
  let closing = false;
  const gone = () => { if (!closing) { closing = true; onGone(); } };
  win.addEventListener('pagehide', gone);
  const poll = window.setInterval(() => win.closed && gone(), 400);
  const mainGone = () => { if (!win.closed) win.close(); };
  window.addEventListener('pagehide', mainGone);

  win.focus();
  return {
    win,
    root,
    dispose: () => {
      closing = true;
      window.clearInterval(poll);
      window.removeEventListener('pagehide', mainGone);
      stopLook();
      if (!win.closed) win.close();
    },
  };
}
