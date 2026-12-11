import { createContext, useContext, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { Icon, type IconName } from '../ui/Icon';
import { useDoc } from './docs';

type Tone = 'blue' | 'green' | 'red' | 'violet' | 'amber' | 'gray';

/** Where the current screen's ribbon is drawn. */
const RibbonSlot = createContext<HTMLElement | null>(null);

export function RibbonHost({ collapsed, children }: { collapsed: boolean; children: ReactNode }) {
  const [node, setNode] = useState<HTMLElement | null>(null);
  return (
    <RibbonSlot.Provider value={node}>
      <div ref={setNode} className={`ribbon ${collapsed ? 'collapsed' : ''}`} role="toolbar" />
      {children}
    </RibbonSlot.Provider>
  );
}

/** A screen puts its commands in the ribbon with <Ribbon>…groups…</Ribbon>. */
export function Ribbon({ children }: { children: ReactNode }) {
  const node = useContext(RibbonSlot);
  const { active } = useDoc();
  return node && active ? createPortal(children, node) : null;
}

export function RibbonGroup({ label, children }: { label: ReactNode; children: ReactNode }) {
  return (
    <div className="rgroup" role="group" aria-label={typeof label === 'string' ? label : undefined}>
      <div className="rgroup-body">{children}</div>
      <div className="rgroup-label">{label}</div>
    </div>
  );
}

/** A column of small buttons inside a group. */
export function RibbonColumn({ children }: { children: ReactNode }) {
  return <div className="rcol">{children}</div>;
}

type ButtonProps = { icon: IconName; label: string; tone?: Tone; onClick?: () => void; disabled?: boolean; shortcut?: string; pressed?: boolean };

/** A big ribbon button. A line break in the label ("\n") wraps it. */
export function RibbonButton({ icon, label, tone = 'blue', onClick, disabled, shortcut, pressed }: ButtonProps) {
  return (
    <button
      type="button"
      className={`rbig ${pressed ? 'pressed' : ''}`}
      onClick={onClick}
      disabled={disabled}
      aria-pressed={pressed}
      title={shortcut ? `${label.replace('\n', ' ')} (${shortcut})` : undefined}
    >
      <Icon name={icon} className={`c-${tone}`} />
      <span>{label}</span>
    </button>
  );
}

export function RibbonSmall({ icon, label, tone = 'gray', onClick, disabled, shortcut, pressed }: ButtonProps) {
  return (
    <button type="button" className={`rsmall ${pressed ? 'pressed' : ''}`} onClick={onClick} disabled={disabled} aria-pressed={pressed} title={shortcut}>
      <Icon name={icon} className={`c-${tone}`} />
      {label}
    </button>
  );
}
