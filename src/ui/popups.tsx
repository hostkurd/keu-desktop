import { createContext, useCallback, useContext, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { Icon, type IconName } from './Icon';

/* ---- Dialog ------------------------------------------------------------ */

/**
 * The text-size zoom on <html> (Settings). Mouse and getBoundingClientRect
 * positions are in screen pixels; `left/top` of a fixed popup are in zoomed
 * CSS pixels, so popups divide by this.
 */
export function zoomFactor(): number {
  const z = parseFloat((document.documentElement.style as CSSStyleDeclaration & { zoom: string }).zoom);
  return Number.isFinite(z) && z > 0 ? z / 100 : 1;
}

/** Open dialogs and dropdowns, newest last: only the top one answers Esc. */
const layerStack: number[] = [];
let nextLayerId = 1;

/** Esc closes this layer only when it is the top one (a dropdown over a dialog over a dialog). */
export function useEscapeLayer(onEscape: () => void, enabled = true) {
  const ref = useRef(onEscape);
  ref.current = onEscape;
  useEffect(() => {
    if (!enabled) return;
    const id = nextLayerId++;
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
  }, [enabled]);
}

export function Dialog({ title, subtitle, icon, iconTone = 'blue', width = 520, height, large, bare, closeOnOverlay = true, onKeyDown, onClose, footer, children }: {
  title: ReactNode; subtitle?: ReactNode; icon?: IconName; iconTone?: 'blue' | 'green' | 'red' | 'violet' | 'amber';
  width?: number;
  /** A fixed height (kept inside the window); the body scrolls. */
  height?: number;
  /** Use almost the whole window (big managers); width and height are ignored. */
  large?: boolean;
  /** No padding in the body: for dialogs with their own layout (side navigation). */
  bare?: boolean;
  /** Close on a click outside the dialog. Off for forms, so a stray click loses nothing. */
  closeOnOverlay?: boolean;
  onKeyDown?: (e: React.KeyboardEvent) => void;
  onClose: () => void; footer?: ReactNode; children: ReactNode;
}) {
  const box = useRef<HTMLDivElement>(null);
  useEscapeLayer(onClose);
  useEffect(() => {
    const prev = document.activeElement as HTMLElement | null;
    const first = box.current?.querySelector<HTMLElement>('.dialog-body input:not([readonly]):not([disabled]), .dialog-body select, .dialog-body textarea, .dialog-body button:not(.iconbtn), input, button:not(.iconbtn)');
    first?.focus();
    return () => prev?.focus?.();
  }, []);
  // Drag the dialog by its title bar; it stays inside the window. Double-click the title bar to centre it again.
  const [at, setAt] = useState({ x: 0, y: 0 });
  const startDrag = (e: React.PointerEvent) => {
    if (large || e.button !== 0 || (e.target as HTMLElement).closest('button, input, select, textarea, a')) return;
    const el = box.current;
    if (!el) return;
    e.preventDefault();
    const r = el.getBoundingClientRect();
    const sx = e.clientX, sy = e.clientY, base = at;
    // How far the dialog may move: keep 80px of it, and the whole title bar, on screen.
    const keep = 80;
    const min = { x: base.x - (r.right - keep), y: base.y - r.top };
    const max = { x: base.x + (window.innerWidth - r.left - keep), y: base.y + (window.innerHeight - r.top - 48) };
    const move = (m: PointerEvent) => setAt({
      x: Math.min(max.x, Math.max(min.x, base.x + m.clientX - sx)),
      y: Math.min(max.y, Math.max(min.y, base.y + m.clientY - sy)),
    });
    const up = () => { window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', up); document.body.classList.remove('dragging'); };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
    document.body.classList.add('dragging');
  };
  const tones = { blue: ['#e7f0fb', '#0b5cad'], green: ['#e6f4ea', '#1f7a3a'], red: ['#fdeceb', '#b42318'], violet: ['#f1ecfb', '#6941c6'], amber: ['#fff1e3', '#b54708'] };
  return createPortal(
    <div className="overlay" onMouseDown={(e) => closeOnOverlay && e.target === e.currentTarget && onClose()}>
      <div ref={box} className={large ? 'dialog large' : 'dialog'} role="dialog" aria-modal="true" style={large ? undefined : { width, height, transform: at.x || at.y ? `translate(${at.x}px, ${at.y}px)` : undefined }} onKeyDown={onKeyDown}>
        <div className={large ? 'dialog-head' : 'dialog-head movable'} onPointerDown={startDrag} onDoubleClick={(e) => !(e.target as HTMLElement).closest('button') && setAt({ x: 0, y: 0 })}>
          {icon && (
            <span style={{ width: 34, height: 34, borderRadius: 8, background: tones[iconTone][0], color: tones[iconTone][1], display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>
              <Icon name={icon} />
            </span>
          )}
          <div className="grow col" style={{ minWidth: 0 }}>
            <span className="dialog-title">{title}</span>
            {subtitle && <span className="muted small">{subtitle}</span>}
          </div>
          <button type="button" className="iconbtn" aria-label="✕" onClick={onClose}><Icon name="x" /></button>
        </div>
        <div className={`dialog-body ${bare ? 'bare' : ''}`}>{children}</div>
        {footer && <div className="dialog-foot">{footer}</div>}
      </div>
    </div>,
    document.body,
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
  const [pos, setPos] = useState<{ left: number; top: number } | null>(null);

  useLayoutEffect(() => {
    if (!state || !ref.current) return setPos(null);
    const r = ref.current.getBoundingClientRect();
    const rtl = document.documentElement.dir === 'rtl';
    let left = rtl ? state.x - r.width : state.x;
    left = Math.max(8, Math.min(left, window.innerWidth - r.width - 8));
    const top = Math.max(8, Math.min(state.y, window.innerHeight - r.height - 8));
    const z = zoomFactor();
    setPos({ left: left / z, top: top / z });
    ref.current.querySelector<HTMLButtonElement>('.mi:not(:disabled)')?.focus();
  }, [state]);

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
  }, [state, onClose]);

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
