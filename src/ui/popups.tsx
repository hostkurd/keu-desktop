import { createContext, useCallback, useContext, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { Icon, type IconName } from './Icon';

/* ---- Dialog ------------------------------------------------------------ */

export function Dialog({ title, subtitle, icon, iconTone = 'blue', width = 520, onClose, footer, children }: {
  title: ReactNode; subtitle?: ReactNode; icon?: IconName; iconTone?: 'blue' | 'green' | 'red' | 'violet' | 'amber';
  width?: number; onClose: () => void; footer?: ReactNode; children: ReactNode;
}) {
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const prev = document.activeElement as HTMLElement | null;
    const first = box.current?.querySelector<HTMLElement>('input, select, textarea, button:not(.iconbtn)');
    first?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        onClose();
      }
    };
    window.addEventListener('keydown', onKey, true);
    return () => {
      window.removeEventListener('keydown', onKey, true);
      prev?.focus?.();
    };
  }, [onClose]);
  const tones = { blue: ['#e7f0fb', '#0b5cad'], green: ['#e6f4ea', '#1f7a3a'], red: ['#fdeceb', '#b42318'], violet: ['#f1ecfb', '#6941c6'], amber: ['#fff1e3', '#b54708'] };
  return createPortal(
    <div className="overlay" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div ref={box} className="dialog" role="dialog" aria-modal="true" style={{ width }}>
        <div className="dialog-head">
          {icon && (
            <span style={{ width: 34, height: 34, borderRadius: 8, background: tones[iconTone][0], color: tones[iconTone][1], display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
              <Icon name={icon} />
            </span>
          )}
          <div className="grow col">
            <span className="dialog-title">{title}</span>
            {subtitle && <span className="muted small">{subtitle}</span>}
          </div>
          <button type="button" className="iconbtn" aria-label="✕" onClick={onClose}><Icon name="x" /></button>
        </div>
        <div className="dialog-body">{children}</div>
        {footer && <div className="dialog-foot">{footer}</div>}
      </div>
    </div>,
    document.body,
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
    setPos({ left, top });
    ref.current.querySelector<HTMLButtonElement>('.mi:not(:disabled)')?.focus();
  }, [state]);

  useEffect(() => {
    if (!state) return;
    const close = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) onClose();
    };
    const key = (e: KeyboardEvent) => {
      if (e.key === 'Escape') { e.stopPropagation(); onClose(); return; }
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
