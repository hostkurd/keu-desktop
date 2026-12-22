import { createContext, useCallback, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { Icon, type IconName } from './Icon';
import { openDialogWindow, windowDo, type DialogWindow } from './popout';
import { useSettingsIfAny } from '../lib/settings';
import { inTauri } from '../lib/api';

/* ---- Host window --------------------------------------------------------- */

/**
 * The window a piece of UI is shown in: the main window, or the pop-out
 * window of a dialog. Menus, dropdowns and inner dialogs open in the same
 * window as the dialog they come from.
 */
export type Host = { win: Window; doc: Document; popped: boolean; label: string };
const MAIN_HOST: Host = { win: window, doc: document, popped: false, label: 'main' };
const HostContext = createContext<Host>(MAIN_HOST);
export const useHost = () => useContext(HostContext);

/* ---- Dialog ------------------------------------------------------------ */

/**
 * The text-size zoom on <html> (Settings). Mouse and getBoundingClientRect
 * positions are in screen pixels; `left/top` of a fixed popup are in zoomed
 * CSS pixels, so popups divide by this.
 */
export function zoomFactor(doc: Document = document): number {
  const z = parseFloat((doc.documentElement.style as CSSStyleDeclaration & { zoom: string }).zoom);
  return Number.isFinite(z) && z > 0 ? z / 100 : 1;
}

/** Open dialogs and dropdowns of each window, newest last: only the top one answers Esc. */
const layerStacks = new WeakMap<Window, number[]>();
let nextLayerId = 1;

/** Esc closes this layer only when it is the top one (a dropdown over a dialog over a dialog). */
export function useEscapeLayer(onEscape: () => void, enabled = true, inWindow?: Window) {
  const ref = useRef(onEscape);
  ref.current = onEscape;
  const host = useHost();
  const window = inWindow ?? host.win;
  useEffect(() => {
    if (!enabled) return;
    const id = nextLayerId++;
    const layerStack = layerStacks.get(window) ?? [];
    layerStacks.set(window, layerStack);
    layerStack.push(id);
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && layerStack[layerStack.length - 1] === id) {
        e.stopPropagation();
        e.preventDefault();
        ref.current();
      }
    };
    window.addEventListener('keydown', onKey, true);
    return () => {
      window.removeEventListener('keydown', onKey, true);
      layerStack.splice(layerStack.indexOf(id), 1);
    };
  }, [enabled, window]);
}

/** The text for the window's title bar: the title, then the parts of the subtitle (a number, chips) kept apart. */
function windowTitle(el: Element) {
  const sub = el.querySelector('.dialog-subtitle');
  const row = sub?.querySelector(':scope > .row');
  const parts = row ? [...row.children].map((x) => x.textContent).filter(Boolean).join(' · ') : sub?.textContent;
  return [el.querySelector('.dialog-title')?.textContent, parts].filter(Boolean).join(' — ');
}

export function Dialog({ title, subtitle, icon, iconTone = 'blue', width = 520, height, large, bare, modeless = large, closeOnOverlay = true, className, onKeyDown, onClose, footer, children }: {
  title: ReactNode; subtitle?: ReactNode; icon?: IconName; iconTone?: 'blue' | 'green' | 'red' | 'violet' | 'amber';
  width?: number;
  /** A fixed height (kept inside the window); the body scrolls. */
  height?: number;
  /** Use almost the whole window (big managers); width and height are ignored. */
  large?: boolean;
  /** No padding in the body: for dialogs with their own layout (side navigation). */
  bare?: boolean;
  /**
   * In its own window, the window behind stays usable and the dialog gets its
   * own taskbar button, minimise and maximise (big managers). Otherwise the
   * dialog is modal, like a Windows form opened with ShowDialog. Default: large.
   */
  modeless?: boolean;
  /** Close on a click outside the dialog. Off for forms, so a stray click loses nothing. */
  closeOnOverlay?: boolean;
  /** Extra class on the dialog box (MessageBox uses "msgbox"). */
  className?: string;
  onKeyDown?: (e: React.KeyboardEvent) => void;
  onClose: () => void; footer?: ReactNode; children: ReactNode;
}) {
  const host = useHost();
  const settings = useSettingsIfAny();
  const box = useRef<HTMLDivElement>(null);
  const closeRef = useRef(onClose);
  closeRef.current = onClose;

  // The dialog always renders into its own holder element. To show it as its
  // own window, that element moves into the new window, so nothing inside is
  // rebuilt: typed text, the selected row and scroll positions all stay.
  const [holder] = useState(() => host.doc.createElement('div'));
  useLayoutEffect(() => {
    holder.className = 'dialog-holder';
    host.doc.body.appendChild(holder);
    return () => holder.remove();
  }, [holder, host.doc]);

  // 'measure': drawn hidden for one frame to learn its size, then 'window'
  // (its own window) or 'inline' (inside the window it came from: the
  // setting is off, or the window could not open).
  const [mode, setMode] = useState<'measure' | 'window' | 'inline'>(() => (settings?.separateWindows ?? true) ? 'measure' : 'inline');
  const [dw, setDw] = useState<DialogWindow | null>(null);
  const job = useRef<{ dead: boolean; w: DialogWindow | null; timer?: number } | null>(null);
  useLayoutEffect(() => {
    const end = () => {
      const j = job.current;
      if (!j) return;
      // Deferred, so React's development double mount does not close the window it just opened.
      j.timer = window.setTimeout(() => { j.dead = true; j.w?.dispose(); job.current = null; }, 0);
    };
    if (job.current) { window.clearTimeout(job.current.timer); return end; }
    if (mode !== 'measure') return;
    const el = box.current;
    if (!el) { setMode('inline'); return; }
    const r = el.getBoundingClientRect();
    const text = windowTitle(el);
    // Never bigger than the screen (a large text size makes a 1240 px form 1550 px wide).
    const scr = host.win.screen;
    const w = Math.min(large ? Math.min(1480, host.win.innerWidth - 24) : r.width, (scr?.availWidth || 9999) - 32);
    // Measured without the dialog's own header: the window has a Windows title bar.
    const h = Math.min(large ? host.win.innerHeight - 24 : r.height, (scr?.availHeight || 9999) - 48);
    const j: { dead: boolean; w: DialogWindow | null; timer?: number } = { dead: false, w: null };
    job.current = j;
    void openDialogWindow({ owner: { label: host.label, win: host.win }, modal: !modeless, resizable: !!(large || height || modeless), title: text || 'KEU', width: w, height: h }, () => closeRef.current())
      .then((made) => {
        if (j.dead) return made?.dispose();
        if (!made) { setMode('inline'); return; }
        j.w = made;
        made.root.appendChild(holder);
        setDw(made);
        setMode('window');
        made.reveal();
      });
    return end;
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const winHost = useMemo<Host | null>(() => (dw ? { win: dw.win, doc: dw.win.document, popped: true, label: dw.label } : null), [dw]);
  const here = winHost ?? host;
  const inWindow = mode === 'window' && !!dw;

  useEscapeLayer(onClose, mode !== 'measure', here.win);
  useEffect(() => {
    if (mode === 'measure') return;
    const prev = host.doc.activeElement as HTMLElement | null;
    const first = box.current?.querySelector<HTMLElement>('[data-autofocus]:not(:disabled)') ?? box.current?.querySelector<HTMLElement>('.dialog-body input:not([readonly]):not([disabled]), .dialog-body select, .dialog-body textarea, .dialog-body button:not(.iconbtn)')
      ?? box.current?.querySelector<HTMLElement>('.dialog-foot button:not(:disabled)');
    first?.focus();
    return () => { if (mode === 'inline') prev?.focus?.(); };
  }, [mode, host.doc]);

  // The window title follows the dialog's title.
  useEffect(() => {
    if (!dw || !box.current) return;
    const text = windowTitle(box.current);
    if (text && dw.win.document.title !== text) dw.win.document.title = text;
  });

  // A dialog without a fixed size keeps its window as tall as its content (data that loads later, errors).
  useEffect(() => {
    if (!dw || large || height || !box.current) return;
    const el = box.current;
    const body = el.querySelector<HTMLElement>('.dialog-body');
    if (!body) return;
    let frame = 0;
    const fit = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        const foot = el.querySelector<HTMLElement>('.dialog-foot')?.getBoundingClientRect().height ?? 0;
        // Rounded up: at 125% or 150% Windows scaling a window a fraction of a pixel short showed a scroll bar.
        const need = Math.ceil(body.scrollHeight + foot);
        const max = dw.win.screen.availHeight - 40;
        const want = Math.min(need, max);
        // A dialog that fits its window never shows a scroll bar; only a taller-than-screen one scrolls.
        body.style.overflowY = need > max ? 'auto' : 'hidden';
        // The width the dialog asked for, not the window's: a reused window reports its old width for a moment.
        // Grow at once when anything is cut off; shrink only by more than 2 px (no size jitter).
        if (want > dw.win.innerHeight || dw.win.innerHeight - want > 2) windowDo(dw.label, 'size', { width: dw.width, height: want });
      });
    };
    const sizes = new ResizeObserver(fit);
    sizes.observe(body);
    const changes = new MutationObserver(fit);
    changes.observe(body, { childList: true, subtree: true });
    fit();
    return () => { cancelAnimationFrame(frame); sizes.disconnect(); changes.disconnect(); };
  }, [dw, large, height]);

  // Drag the dialog by its title bar; it stays inside the window. Double-click the title bar to centre it again.
  const [at, setAt] = useState({ x: 0, y: 0 });
  const startDrag = (e: React.PointerEvent) => {
    if (large || mode !== 'inline' || e.button !== 0 || (e.target as HTMLElement).closest('button, input, select, textarea, a')) return;
    const el = box.current;
    if (!el) return;
    e.preventDefault();
    const { win, doc } = host;
    const r = el.getBoundingClientRect();
    const sx = e.clientX, sy = e.clientY, base = at;
    // How far the dialog may move: keep 80px of it, and the whole title bar, on screen.
    const keep = 80;
    const min = { x: base.x - (r.right - keep), y: base.y - r.top };
    const max = { x: base.x + (win.innerWidth - r.left - keep), y: base.y + (win.innerHeight - r.top - 48) };
    const move = (m: PointerEvent) => setAt({
      x: Math.min(max.x, Math.max(min.x, base.x + m.clientX - sx)),
      y: Math.min(max.y, Math.max(min.y, base.y + m.clientY - sy)),
    });
    const up = () => { win.removeEventListener('pointermove', move); win.removeEventListener('pointerup', up); doc.body.classList.remove('dragging'); };
    win.addEventListener('pointermove', move);
    win.addEventListener('pointerup', up);
    doc.body.classList.add('dragging');
  };

  const tones = { blue: ['#e7f0fb', '#0b5cad'], green: ['#e6f4ea', '#1f7a3a'], red: ['#fdeceb', '#b42318'], violet: ['#f1ecfb', '#6941c6'], amber: ['#fff1e3', '#b54708'] };
  const cls = ['dialog', large && 'large', inWindow && 'popped', className].filter(Boolean).join(' ');
  const overlayCls = mode === 'measure' ? 'overlay measuring' : inWindow ? 'overlay popped' : 'overlay';
  return (
    <>
      {createPortal(
        <HostContext.Provider value={here}>
          <ToastScope local={inWindow}>
            <div className={overlayCls} onMouseDown={(e) => mode === 'inline' && closeOnOverlay && e.target === e.currentTarget && onClose()}>
              <div ref={box} className={cls} role="dialog" aria-modal={!inWindow} style={large || inWindow ? undefined : { width, height, transform: at.x || at.y ? `translate(${at.x}px, ${at.y}px)` : undefined }} onKeyDown={onKeyDown}>
                <div className={large ? 'dialog-head' : 'dialog-head movable'} onPointerDown={startDrag} onDoubleClick={(e) => !(e.target as HTMLElement).closest('button') && setAt({ x: 0, y: 0 })}>
                  {icon && (
                    <span style={{ width: 34, height: 34, borderRadius: 8, background: tones[iconTone][0], color: tones[iconTone][1], display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>
                      <Icon name={icon} />
                    </span>
                  )}
                  <div className="grow col" style={{ minWidth: 0 }}>
                    <span className="dialog-title">{title}</span>
                    {subtitle && <span className="dialog-subtitle muted small">{subtitle}</span>}
                  </div>
                  <button type="button" className="iconbtn" aria-label="✕" onClick={onClose}><Icon name="x" /></button>
                </div>
                <div className={`dialog-body ${bare ? 'bare' : ''}`}>{children}</div>
                {footer && <div className="dialog-foot">{footer}</div>}
              </div>
            </div>
          </ToastScope>
        </HostContext.Provider>,
        holder,
      )}
      {/* In the desktop app Windows blocks the window behind a modal dialog; in a browser a shade stands in. */}
      {inWindow && !modeless && !inTauri && createPortal(<div className="overlay shade" onMouseDown={() => { dw.win.focus(); windowDo(dw.label, 'focus'); }} />, host.doc.body)}
    </>
  );
}

/* ---- Message box --------------------------------------------------------- */

export type MessageKind = 'warning' | 'error' | 'info' | 'question';
export type MessageButton = {
  label: ReactNode;
  onClick: () => void;
  /** The accent button (the answer the box asks for). One per box. */
  primary?: boolean;
  /** Has the keyboard focus when the box opens. Default: the first button; for a risky
   *  primary (delete, discard) give it to the safe button, as Windows does. */
  focus?: boolean;
  busy?: boolean;
  disabled?: boolean;
};

/** The Windows system icons, drawn as SVG (32 px, like a Windows message box). */
function MessageIcon({ kind }: { kind: MessageKind }) {
  if (kind === 'warning') {
    return (
      <svg width="32" height="32" viewBox="0 0 32 32" aria-hidden="true">
        <path d="M14.3 3.6a2 2 0 0 1 3.4 0l12.6 22.2A2 2 0 0 1 28.6 29H3.4a2 2 0 0 1-1.7-3L14.3 3.6z" fill="#FFC83D" stroke="#C69200" strokeWidth="1" />
        <rect x="14.6" y="10" width="2.8" height="10.5" rx="1.4" fill="#1F1F1F" />
        <circle cx="16" cy="24.2" r="1.7" fill="#1F1F1F" />
      </svg>
    );
  }
  const fill = kind === 'error' ? '#D13438' : '#0F6CBD';
  return (
    <svg width="32" height="32" viewBox="0 0 32 32" aria-hidden="true">
      <circle cx="16" cy="16" r="14.5" fill={fill} />
      {kind === 'error' && <path d="M11 11l10 10M21 11L11 21" stroke="#fff" strokeWidth="2.6" strokeLinecap="round" />}
      {kind === 'info' && <><rect x="14.6" y="13.5" width="2.8" height="10" rx="1.4" fill="#fff" /><circle cx="16" cy="9.6" r="1.8" fill="#fff" /></>}
      {kind === 'question' && <><path d="M12.2 12.4a3.9 3.9 0 1 1 5.7 3.5c-1.2.6-1.9 1.4-1.9 2.7v.6" fill="none" stroke="#fff" strokeWidth="2.6" strokeLinecap="round" /><circle cx="16" cy="23.6" r="1.7" fill="#fff" /></>}
    </svg>
  );
}

/**
 * A Windows-style message box (Khalat, 2026-12-15): the window caption, a
 * system icon beside the text (an optional bold main line, then details),
 * and a light grey button bar with equal-width buttons at the end. Never
 * scrolls: the window is as tall as its text.
 */
export function MessageBox({ kind = 'warning', title, heading, children, buttons, onClose, width = 440 }: {
  kind?: MessageKind; title: ReactNode; heading?: ReactNode; children?: ReactNode;
  buttons: MessageButton[]; onClose: () => void; width?: number;
}) {
  const focusAt = Math.max(0, buttons.findIndex((b) => b.focus));
  return (
    <Dialog title={title} width={width} onClose={onClose} className="msgbox"
      footer={buttons.map((b, i) => (
        <button key={i} type="button" className={`btn mb-btn ${b.primary ? 'primary' : ''}`} disabled={b.disabled || b.busy} onClick={b.onClick} data-autofocus={i === focusAt ? '' : undefined}>
          {b.busy && <span className="spinner" style={{ width: 14, height: 14 }} />}
          {b.label}
        </button>
      ))}>
      <div className="mb-content">
        <MessageIcon kind={kind} />
        <div className="mb-text">
          {heading && <div className="mb-heading">{heading}</div>}
          {children}
        </div>
      </div>
    </Dialog>
  );
}

/** A side navigation and the chosen section, for large dialogs and settings. */
/** fill: the section fills the dialog height and its table scrolls inside (one scrollbar). */
export function SideLayout({ nav, children, mainRef, fill }: { nav: ReactNode; children: ReactNode; mainRef?: React.Ref<HTMLDivElement>; fill?: boolean }) {
  return (
    <>
      <nav className="side-nav">{nav}</nav>
      <div ref={mainRef} className={`side-main ${fill ? 'fill' : ''}`}>{children}</div>
    </>
  );
}

/** The title of a section in a SideLayout. */
export function SectionTitle({ icon, title, hint }: { icon?: IconName; title: ReactNode; hint?: ReactNode }) {
  return (
    <div className="section-title">
      {icon && <Icon name={icon} size={18} />}
      <div className="col" style={{ gap: 2 }}>
        <span>{title}</span>
        {hint && <span className="muted small" style={{ fontWeight: 400 }}>{hint}</span>}
      </div>
    </div>
  );
}

/* ---- Menus (File menu, right-click) ------------------------------------ */

export type MenuItem =
  | { separator: true }
  | { label: ReactNode; icon?: IconName; tone?: 'blue' | 'green' | 'red' | 'violet' | 'amber' | 'gray'; shortcut?: string; danger?: boolean; disabled?: boolean; onSelect: () => void };

export type MenuState = { x: number; y: number; head?: ReactNode; items: MenuItem[] } | null;

/** A menu at a point on the screen, kept inside the window, closed by a click outside or Esc. Arrow keys move. */
export function Menu({ state, onClose }: { state: MenuState; onClose: () => void }) {
  const ref = useRef<HTMLDivElement>(null);
  const { win: window, doc: document } = useHost();
  const [pos, setPos] = useState<{ left: number; top: number } | null>(null);

  useLayoutEffect(() => {
    if (!state || !ref.current) return setPos(null);
    const r = ref.current.getBoundingClientRect();
    const rtl = document.documentElement.dir === 'rtl';
    let left = rtl ? state.x - r.width : state.x;
    left = Math.max(8, Math.min(left, window.innerWidth - r.width - 8));
    const top = Math.max(8, Math.min(state.y, window.innerHeight - r.height - 8));
    const z = zoomFactor(document);
    setPos({ left: left / z, top: top / z });
    ref.current.querySelector<HTMLButtonElement>('.mi:not(:disabled)')?.focus();
  }, [state, window, document]);

  // Esc closes the menu only, not the dialog under it.
  useEscapeLayer(onClose, !!state);

  useEffect(() => {
    if (!state) return;
    const close = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) onClose();
    };
    const key = (e: KeyboardEvent) => {
      if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;
      e.preventDefault();
      const items = Array.from(ref.current?.querySelectorAll<HTMLButtonElement>('.mi:not(:disabled)') ?? []);
      const i = items.indexOf(document.activeElement as HTMLButtonElement);
      const next = e.key === 'ArrowDown' ? (i + 1) % items.length : (i - 1 + items.length) % items.length;
      items[next]?.focus();
    };
    window.addEventListener('mousedown', close, true);
    window.addEventListener('keydown', key, true);
    window.addEventListener('blur', onClose);
    window.addEventListener('resize', onClose);
    return () => {
      window.removeEventListener('mousedown', close, true);
      window.removeEventListener('keydown', key, true);
      window.removeEventListener('blur', onClose);
      window.removeEventListener('resize', onClose);
    };
  }, [state, onClose, window, document]);

  if (!state) return null;
  return createPortal(
    <div ref={ref} className="menu" role="menu" style={pos ?? { left: -9999, top: -9999 }} onContextMenu={(e) => e.preventDefault()}>
      {state.head && <div className="menu-head">{state.head}</div>}
      {state.items.map((item, i) =>
        'separator' in item ? (
          <div key={i} className="menu-sep" />
        ) : (
          <button
            key={i}
            type="button"
            role="menuitem"
            className={`mi ${item.danger ? 'danger' : ''}`}
            disabled={item.disabled}
            onClick={() => { onClose(); item.onSelect(); }}
          >
            {item.icon && <Icon name={item.icon} className={item.danger ? '' : `c-${item.tone ?? 'blue'}`} />}
            <span>{item.label}</span>
            {item.shortcut && <span className="kbd">{item.shortcut}</span>}
          </button>
        ),
      )}
    </div>,
    document.body,
  );
}

export function useMenu() {
  const [state, setState] = useState<MenuState>(null);
  const close = useCallback(() => setState(null), []);
  return { state, open: setState, close };
}

/* ---- Toasts ------------------------------------------------------------ */

type Toast = { id: number; text: ReactNode; tone: 'ok' | 'bad' };
const ToastContext = createContext<(text: ReactNode, tone?: 'ok' | 'bad') => void>(() => {});

export function ToastProvider({ children }: { children: ReactNode }) {
  const [toasts, setToasts] = useState<Toast[]>([]);
  const push = useCallback((text: ReactNode, tone: 'ok' | 'bad' = 'ok') => {
    const id = Date.now() + Math.random();
    setToasts((all) => [...all, { id, text, tone }]);
    setTimeout(() => setToasts((all) => all.filter((t) => t.id !== id)), tone === 'bad' ? 7000 : 3500);
  }, []);
  return (
    <ToastContext.Provider value={push}>
      {children}
      <div className="toasts" role="status" aria-live="polite">
        {toasts.map((t) => (
          <div key={t.id} className={`toast ${t.tone === 'bad' ? 'bad' : ''}`}>
            <Icon name={t.tone === 'bad' ? 'alert' : 'check'} />
            <span>{t.text}</span>
          </div>
        ))}
      </div>
    </ToastContext.Provider>
  );
}

export const useToast = () => useContext(ToastContext);

/** Toasts of a popped-out dialog show in its own window; otherwise they go to the main window's list. */
function ToastScope({ local, children }: { local: boolean; children: ReactNode }) {
  const parent = useContext(ToastContext);
  const [toasts, setToasts] = useState<Toast[]>([]);
  const push = useCallback((text: ReactNode, tone: 'ok' | 'bad' = 'ok') => {
    const id = Date.now() + Math.random();
    setToasts((all) => [...all, { id, text, tone }]);
    setTimeout(() => setToasts((all) => all.filter((x) => x.id !== id)), tone === 'bad' ? 7000 : 3500);
  }, []);
  return (
    <ToastContext.Provider value={local ? push : parent}>
      {children}
      <div className="toasts" role="status" aria-live="polite">
        {local && toasts.map((x) => (
          <div key={x.id} className={`toast ${x.tone === 'bad' ? 'bad' : ''}`}>
            <Icon name={x.tone === 'bad' ? 'alert' : 'check'} />
            <span>{x.text}</span>
          </div>
        ))}
      </div>
    </ToastContext.Provider>
  );
}
