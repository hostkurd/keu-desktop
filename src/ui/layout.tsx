import type { ReactNode } from 'react';
import { useI18n } from '../lib/i18n';
import { initial } from '../lib/text';
import { Button } from './controls';
import { Icon, type IconName } from './Icon';

/** A white box with an optional title row. */
export function Card({ title, icon, tone = 'blue', actions, children, className = '', style }: {
  title?: ReactNode; icon?: IconName; tone?: string; actions?: ReactNode; children: ReactNode; className?: string; style?: React.CSSProperties;
}) {
  return (
    <section className={`card ${className}`} style={style}>
      {title && (
        <div className="card-head">
          {icon && <Icon name={icon} className={`c-${tone}`} />}
          <span className="grow">{title}</span>
          {actions}
        </div>
      )}
      {children}
    </section>
  );
}

/** A form section: a card holding a 3-column grid of fields. */
export function FormSection({ title, icon, children, columns = 3 }: { title: ReactNode; icon: IconName; children: ReactNode; columns?: number }) {
  return (
    <Card title={title} icon={icon}>
      <div className="form-grid" style={{ gridTemplateColumns: `repeat(${columns}, minmax(0, 1fr))` }}>{children}</div>
    </Card>
  );
}

/**
 * A titled group box (Windows "GroupBox" look) for dialog forms: a header row
 * with an icon and title, then its fields. `columns` sets the field grid;
 * pass `columns={0}` to lay out the children yourself.
 */
export function GroupBox({ title, icon, extra, columns = 2, className = '', children }: {
  title: ReactNode; icon: IconName; extra?: ReactNode; columns?: number; className?: string; children: ReactNode;
}) {
  return (
    <section className={`group-box ${className}`}>
      <header><Icon name={icon} size={15} /><span className="grow">{title}</span>{extra}</header>
      {columns > 0
        ? <div className="form-grid" style={{ gridTemplateColumns: `repeat(${columns}, minmax(0, 1fr))` }}>{children}</div>
        : <div className="group-box-body">{children}</div>}
    </section>
  );
}

/** A side panel (filters, quick links): fixed width, scrolls by itself. */
export function Pane({ width = 236, side = 'start', children }: { width?: number; side?: 'start' | 'end'; children: ReactNode }) {
  const style: React.CSSProperties = { width };
  if (side === 'end') {
    style.borderInlineEnd = 'none';
    style.borderInlineStart = '1px solid var(--line)';
    style.background = 'var(--surface)';
  }
  return <aside className="pane" style={style}>{children}</aside>;
}

export function PaneTitle({ children, action }: { children: ReactNode; action?: ReactNode }) {
  return <div className="pane-title"><span className="grow">{children}</span>{action}</div>;
}

export function NavItem({ icon, label, count, active, onClick }: { icon?: IconName; label: ReactNode; count?: ReactNode; active?: boolean; onClick: () => void }) {
  return (
    <button type="button" className={`nav ${active ? 'on' : ''}`} onClick={onClick} aria-current={active || undefined}>
      {icon && <Icon name={icon} size={16} />}
      <span className="grow">{label}</span>
      {count !== undefined && <span className="muted" style={{ fontSize: 11.5 }}>{count}</span>}
    </button>
  );
}

export function Toolbar({ children }: { children: ReactNode }) {
  return <div className="toolbar">{children}</div>;
}

/** A round picture of a person: their photo when there is one, else the first letter of the name. */
export function Avatar({ name, size = 28, src }: { name: string | null | undefined; size?: number; src?: string | null }) {
  if (src) return <span className="avatar photo" style={{ width: size, height: size, backgroundImage: `url("${src}")` }} aria-hidden="true" />;
  return <span className="avatar" style={{ width: size, height: size, fontSize: Math.round(size * 0.4) }} aria-hidden="true">{initial(name)}</span>;
}

/** Page controls under a grid: "1–50 of 3,412" and previous/next. */
export function Pager({ page, lastPage, perPage, total, onPage }: { page: number; lastPage: number; perPage: number; total: number; onPage: (p: number) => void }) {
  const { t, number, dir } = useI18n();
  const from = total === 0 ? 0 : (page - 1) * perPage + 1;
  const to = Math.min(total, page * perPage);
  return (
    <div className="pager">
      <span className="muted">{number(from)}–{number(to)} {t('of')} {number(total)}</span>
      <span className="grow" />
      <Button size="sm" aria-label={t('previous')} disabled={page <= 1} onClick={() => onPage(page - 1)}>
        <Icon name={dir === 'rtl' ? 'chevr' : 'chevl'} size={16} />
      </Button>
      <span>{number(page)} / {number(Math.max(1, lastPage))}</span>
      <Button size="sm" aria-label={t('next')} disabled={page >= lastPage} onClick={() => onPage(page + 1)}>
        <Icon name={dir === 'rtl' ? 'chevl' : 'chevr'} size={16} />
      </Button>
    </div>
  );
}

/** A number tile for dashboards. */
export function Stat({ icon, tone, label, value, sub, onClick }: { icon: IconName; tone: 'blue' | 'violet' | 'amber' | 'green' | 'red'; label: ReactNode; value: ReactNode; sub?: ReactNode; onClick?: () => void }) {
  const bg = { blue: '#e7f0fb', violet: '#f1ecfb', amber: '#fff1e3', green: '#e6f4ea', red: '#fdeceb' }[tone];
  const body = (
    <>
      <span style={{ width: 42, height: 42, borderRadius: 10, background: bg, display: 'flex', alignItems: 'center', justifyContent: 'center' }} className={`c-${tone}`}>
        <Icon name={icon} size={22} />
      </span>
      <span className="col" style={{ gap: 2, alignItems: 'flex-start' }}>
        <span className="muted" style={{ fontSize: 12.5 }}>{label}</span>
        <span style={{ fontSize: 26, fontWeight: 700, lineHeight: 1.2 }}>{value}</span>
        {sub && <span className="muted small">{sub}</span>}
      </span>
    </>
  );
  const style: React.CSSProperties = { padding: 16, display: 'flex', gap: 14, alignItems: 'flex-start', textAlign: 'start', width: '100%' };
  return onClick ? <button type="button" className="card" style={{ ...style, cursor: 'pointer' }} onClick={onClick}>{body}</button> : <div className="card" style={style}>{body}</div>;
}

/** A labelled bar for a share of a whole (0–100). */
export function Bar({ label, value, percent, color }: { label: ReactNode; value: ReactNode; percent: number; color: string }) {
  return (
    <div className="col" style={{ gap: 5 }}>
      <div className="row" style={{ fontSize: 12.5 }}><span className="grow">{label}</span><b>{value}</b></div>
      <div style={{ height: 8, borderRadius: 4, background: 'var(--line-2)' }}>
        <div style={{ width: `${Math.max(0, Math.min(100, percent))}%`, height: 8, borderRadius: 4, background: color }} />
      </div>
    </div>
  );
}
