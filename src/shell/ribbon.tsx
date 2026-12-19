import { useConnection } from '../lib/connection';
import { createContext, useCallback, useContext, useEffect, useId, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { Icon, type IconName } from '../ui/Icon';
import { useEscapeLayer, useHost, zoomFactor } from '../ui/popups';
import { useDoc } from './docs';

type Tone = 'blue' | 'green' | 'red' | 'violet' | 'amber' | 'gray';

/** Where the current screen's ribbon is drawn. */
const RibbonSlot = createContext<HTMLElement | null>(null);

/**
 * Fitting the ribbon to the window, the way Office does it: when the groups
 * don't fit, groups are folded from the end into one button each, and the
 * button opens the group's commands in a drop-down panel. Never a scroll bar.
 */
type Fit = {
  register: (id: string, el: HTMLElement) => () => void;
  folded: ReadonlySet<string>;
  /** The first icon of the group, as it was drawn open (for its folded button). */
  iconOf: (id: string) => string;
};
const RibbonFit = createContext<Fit | null>(null);
/** Width of a folded group, until one has been measured. */
const FOLDED_WIDTH = 78;

export function RibbonHost({ collapsed, children }: { collapsed: boolean; children: ReactNode }) {
  const [node, setNode] = useState<HTMLElement | null>(null);
  const [folded, setFolded] = useState<ReadonlySet<string>>(new Set());
  const groups = useRef(new Map<string, { el: HTMLElement; open: number; folded: number; icon: string }>());
  const frame = useRef(0);

  const fit = useCallback(() => {
    cancelAnimationFrame(frame.current);
    frame.current = requestAnimationFrame(() => {
      if (!node || !node.clientWidth) return;
      const style = getComputedStyle(node);
      const room = node.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight);
      // Groups in the order they are drawn; widths as last measured open and folded.
      const order = Array.from(node.children).map((el) => (el as HTMLElement).dataset.gid).filter((id): id is string => !!id && groups.current.has(id));
      for (const id of order) {
        const g = groups.current.get(id)!;
        if (g.el.classList.contains('folded')) g.folded = g.el.offsetWidth || g.folded;
        else {
          g.open = g.el.offsetWidth;
          const ico = g.el.querySelector('.rgroup-body .ico');
          if (ico) g.icon = ico.outerHTML;
        }
      }
      let total = order.reduce((sum, id) => sum + groups.current.get(id)!.open, 0);
      const next = new Set<string>();
      // From the end, like Office; a group that is hardly wider than its folded button stays open.
      for (let i = order.length - 1; i >= 0 && total > room; i--) {
        const g = groups.current.get(order[i])!;
        if (g.open - g.folded < 24) continue;
        total -= g.open - g.folded;
        next.add(order[i]);
      }
      setFolded((prev) => (prev.size === next.size && [...next].every((id) => prev.has(id)) ? prev : next));
    });
  }, [node]);

  // Fit again when the window, the screen's groups or a group's width change.
  const watch = useRef<ResizeObserver | null>(null);
  useEffect(() => {
    if (!node) return;
    const ro = new ResizeObserver(fit);
    watch.current = ro;
    ro.observe(node);
    groups.current.forEach((g) => ro.observe(g.el));
    const mo = new MutationObserver(fit);
    mo.observe(node, { childList: true });
    return () => { ro.disconnect(); mo.disconnect(); watch.current = null; cancelAnimationFrame(frame.current); };
  }, [node, fit]);

  const register = useCallback((id: string, el: HTMLElement) => {
    groups.current.set(id, { el, open: el.offsetWidth, folded: FOLDED_WIDTH, icon: el.querySelector('.rgroup-body .ico')?.outerHTML ?? '' });
    watch.current?.observe(el);
    fit();
    return () => { watch.current?.unobserve(el); groups.current.delete(id); fit(); };
  }, [fit]);
  const value = useMemo<Fit>(() => ({ register, folded, iconOf: (id) => groups.current.get(id)?.icon ?? '' }), [register, folded]);

  return (
    <RibbonSlot.Provider value={node}>
      <RibbonFit.Provider value={value}>
        <div ref={setNode} className={`ribbon ${collapsed ? 'collapsed' : ''}`} role="toolbar" />
        {children}
      </RibbonFit.Provider>
    </RibbonSlot.Provider>
  );
}

/** A screen puts its commands in the ribbon with <Ribbon>…groups…</Ribbon>. */
export function Ribbon({ children }: { children: ReactNode }) {
  const node = useContext(RibbonSlot);
  const { active } = useDoc();
  return node && active ? createPortal(children, node) : null;
}

export function RibbonGroup({ label, icon, children }: { label: ReactNode; /** Icon of the folded group's button (default: the group's first icon). */ icon?: IconName; children: ReactNode }) {
  const fit = useContext(RibbonFit);
  const id = useId();
  const ref = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);
  const button = useRef<HTMLButtonElement>(null);
  useLayoutEffect(() => (fit && ref.current ? fit.register(id, ref.current) : undefined), [fit?.register, id]); // eslint-disable-line react-hooks/exhaustive-deps
  const folded = !!fit?.folded.has(id);
  useEffect(() => { if (!folded) setOpen(false); }, [folded]);
  const name = typeof label === 'string' ? label : undefined;

  if (folded) {
    const copied = fit!.iconOf(id);
    return (
      <div ref={ref} className="rgroup folded" data-gid={id} role="group" aria-label={name}>
        <div className="rgroup-body">
          <button ref={button} type="button" className={`rbig rfold ${open ? 'pressed' : ''}`} aria-haspopup="true" aria-expanded={open} onClick={() => setOpen((o) => !o)}>
            {icon ? <Icon name={icon} /> : copied ? <span className="rfold-ico" dangerouslySetInnerHTML={{ __html: copied }} /> : <Icon name="grid" />}
            <span>{label} <Icon name="chevd" size={10} className="rfold-arrow" /></span>
          </button>
        </div>
        {open && button.current && (
          <RibbonPanel anchor={button.current} onClose={() => setOpen(false)}>
            <div className="rgroup" role="group" aria-label={name}>
              <div className="rgroup-body">{children}</div>
              <div className="rgroup-label">{label}</div>
            </div>
          </RibbonPanel>
        )}
      </div>
    );
  }
  return (
    <div ref={ref} className="rgroup" data-gid={id} role="group" aria-label={name}>
      <div className="rgroup-body">{children}</div>
      <div className="rgroup-label">{label}</div>
    </div>
  );
}

/** A folded group's commands, in a panel under its button. A command closes it. */
function RibbonPanel({ anchor, onClose, children }: { anchor: HTMLElement; onClose: () => void; children: ReactNode }) {
  const { win, doc } = useHost();
  const box = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState<{ left: number; top: number } | null>(null);
  useEscapeLayer(onClose);
  useLayoutEffect(() => {
    const place = () => {
      const r = anchor.getBoundingClientRect();
      const w = box.current?.getBoundingClientRect().width ?? 0;
      const rtl = doc.documentElement.dir === 'rtl';
      let left = rtl ? r.right - w : r.left;
      left = Math.min(Math.max(6, left), win.innerWidth - w - 6);
      const z = zoomFactor(doc);
      setPos({ left: left / z, top: (r.bottom + 2) / z });
    };
    place();
    win.addEventListener('resize', onClose);
    return () => win.removeEventListener('resize', onClose);
  }, [anchor, win, doc, onClose]);
  useLayoutEffect(() => {
    const down = (e: MouseEvent) => { if (!box.current?.contains(e.target as Node) && !anchor.contains(e.target as Node)) onClose(); };
    win.addEventListener('mousedown', down, true);
    return () => win.removeEventListener('mousedown', down, true);
  }, [anchor, win, onClose]);
  useEffect(() => { box.current?.querySelector<HTMLElement>('button:not(:disabled)')?.focus(); }, []);
  return createPortal(
    <div ref={box} className="ribbon-panel" role="toolbar" style={pos ? { left: pos.left, top: pos.top } : { visibility: 'hidden', left: 0, top: 0 }}
      onClick={(e) => { const b = (e.target as HTMLElement).closest('button'); if (b && !b.disabled && !b.getAttribute('aria-haspopup')) setTimeout(onClose, 0); }}>
      {children}
    </div>,
    doc.body,
  );
}

/** A column of small buttons inside a group. */
export function RibbonColumn({ children }: { children: ReactNode }) {
  return <div className="rcol">{children}</div>;
}

type ButtonProps = { icon: IconName; label: string; tone?: Tone; onClick?: () => void; disabled?: boolean; shortcut?: string; pressed?: boolean; changes?: boolean; /** A small red count on the icon (e.g. requests waiting). */ badge?: number };

/**
 * Buttons that change data are greyed out while the server can't be reached
 * (Khalat, 2026-12-15); viewing, filtering, printing and exporting stay on.
 * `changes` says it outright; without it the icon tells.
 */
const CHANGE_ICONS = new Set<IconName>(['userplus', 'plus', 'edit', 'trash', 'money', 'receipt', 'void', 'pause', 'promote', 'demote', 'leave', 'upload', 'key', 'check']);
function useOfflineLock(icon: IconName, changes?: boolean) {
  const { status } = useConnection();
  return status !== 'ok' && (changes ?? CHANGE_ICONS.has(icon));
}

/** A big ribbon button. Keep the label short: one or two words. */
export function RibbonButton({ icon, label, tone = 'blue', onClick, disabled, shortcut, pressed, changes, badge }: ButtonProps) {
  disabled = useOfflineLock(icon, changes) || disabled;
  return (
    <button
      type="button"
      className={`rbig ${pressed ? 'pressed' : ''}`}
      onClick={onClick}
      disabled={disabled}
      aria-pressed={pressed}
      title={shortcut ? `${label} (${shortcut})` : undefined}
    >
      {badge ? <i className="rb-ico"><Icon name={icon} className={`c-${tone}`} /><b className="rb-badge">{badge > 99 ? '99+' : badge}</b></i> : <Icon name={icon} className={`c-${tone}`} />}
      <span>{label}</span>
    </button>
  );
}

export function RibbonSmall({ icon, label, tone = 'gray', onClick, disabled, shortcut, pressed, changes }: ButtonProps) {
  disabled = useOfflineLock(icon, changes) || disabled;
  return (
    <button type="button" className={`rsmall ${pressed ? 'pressed' : ''}`} onClick={onClick} disabled={disabled} aria-pressed={pressed} title={shortcut}>
      <Icon name={icon} className={`c-${tone}`} />
      {label}
    </button>
  );
}
