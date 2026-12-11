import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { useQuery } from '@tanstack/react-query';
import { api, type Page } from '../lib/api';
import { useI18n } from '../lib/i18n';
import type { EngineerRef, EngineerRow } from '../lib/types';
import { Field, Spinner } from './controls';
import { Icon } from './Icon';
import { useDropdownPlacement } from './LookupPicker';
import { useEscapeLayer } from './popups';

type Props = {
  label: ReactNode;
  /** The chosen engineer id, or null. */
  value: number | null;
  /** How the chosen engineer shows (from the record that links to them). */
  shown?: EngineerRef | null;
  onValue: (id: number | null, engineer: EngineerRef | null) => void;
  required?: boolean;
  error?: string;
  hint?: string;
  /** Text to search for when the list opens empty, e.g. an old typed owner name. */
  suggest?: string | null;
  disabled?: boolean;
  fieldClass?: string;
};

/**
 * Picks one engineer out of the whole register. Looks like a lookup field, but
 * the list is not loaded up front: it asks the server as you type (name, KEU
 * number or phone) and shows the first 20 matches.
 */
export function EngineerSearch({ label, value, shown, onValue, required, error, hint, suggest, disabled, fieldClass }: Props) {
  const { t } = useI18n();
  const [open, setOpen] = useState<{ q: string } | null>(null);
  const anchor = useRef<HTMLButtonElement>(null);
  const close = (refocus = true) => {
    setOpen(null);
    if (refocus) anchor.current?.focus();
  };

  return (
    <Field label={label} required={required} error={error} hint={hint} className={fieldClass}>
      {(id) => (
        <>
          <button
            ref={anchor}
            id={id}
            type="button"
            className={`picker ${error ? 'invalid' : ''} ${open ? 'open' : ''}`}
            disabled={disabled}
            aria-haspopup="listbox"
            aria-expanded={open !== null}
            onClick={() => setOpen(open ? null : { q: value ? '' : suggest ?? '' })}
            onKeyDown={(e) => {
              if (e.key === 'F4' || e.key === 'Enter' || e.key === ' ' || (e.key === 'ArrowDown' && !e.ctrlKey)) { e.preventDefault(); setOpen({ q: value ? '' : suggest ?? '' }); return; }
              if ((e.key === 'Delete' || e.key === 'Backspace') && !required) { e.preventDefault(); onValue(null, null); return; }
              if (e.key.length === 1 && !e.ctrlKey && !e.altKey && !e.metaKey) { e.preventDefault(); setOpen({ q: e.key }); }
            }}
          >
            {value && shown ? (
              <span className="value row" style={{ gap: 8 }}>
                <span className="ltr muted">{shown.keu_id}</span>
                <span>{shown.full_name}</span>
              </span>
            ) : (
              <span className="value empty">{t('searchEngineerPh')}</span>
            )}
            <Icon name="users" size={15} className="caret" />
          </button>
          {open && anchor.current && (
            <EngineerDropdown
              anchor={anchor.current}
              current={value}
              initialQuery={open.q}
              optional={!required && value !== null}
              label={typeof label === 'string' ? label : t('engineer')}
              onPick={(e) => { onValue(e ? e.id : null, e ? { keu_id: e.keu_id, full_name: e.full_name } : null); close(); }}
              onClose={close}
            />
          )}
        </>
      )}
    </Field>
  );
}

function EngineerDropdown({ anchor, current, initialQuery, optional, label, onPick, onClose }: {
  anchor: HTMLElement; current: number | null; initialQuery: string; optional: boolean; label: string;
  onPick: (e: EngineerRow | null) => void; onClose: (refocus?: boolean) => void;
}) {
  const { t } = useI18n();
  const box = useRef<HTMLDivElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const [q, setQ] = useState(initialQuery);
  const [debounced, setDebounced] = useState(initialQuery.trim());
  const [active, setActive] = useState(0);
  useEscapeLayer(() => onClose());
  const pos = useDropdownPlacement(anchor, box, onClose, 420);

  useEffect(() => {
    const id = setTimeout(() => setDebounced(q.trim()), 250);
    return () => clearTimeout(id);
  }, [q]);

  const found = useQuery({
    queryKey: ['engineers', 'search', debounced],
    enabled: debounced.length >= 2,
    queryFn: () => api.get<Page<EngineerRow>>('/engineers', { q: debounced, per_page: 20, sort: 'full_name' }).then((r) => r.data),
    staleTime: 60_000,
  });
  const rows = debounced.length >= 2 ? found.data ?? [] : [];
  const items: (EngineerRow | null)[] = [...(optional ? [null] : []), ...rows];
  useEffect(() => setActive(0), [debounced, found.data]);

  const keyMove = useRef(false);
  useLayoutEffect(() => {
    if (!keyMove.current) return;
    keyMove.current = false;
    listRef.current?.querySelector<HTMLElement>(`[data-i="${active}"]`)?.scrollIntoView({ block: 'nearest' });
  }, [active]);
  const move = (to: number) => {
    keyMove.current = true;
    setActive(Math.max(0, Math.min(items.length - 1, to)));
  };

  if (!pos) return null;
  return createPortal(
    <div ref={box} className="dropdown" style={{ left: pos.left, top: pos.top, bottom: pos.bottom, width: pos.width, maxHeight: pos.maxHeight }} role="dialog" aria-label={label}>
      <div className="dropdown-search">
        <div className="search">
          <Icon name="search" size={15} />
          <input
            className="input"
            autoFocus
            value={q}
            placeholder={t('searchEngineerPh')}
            aria-label={t('search')}
            onChange={(e) => setQ(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'ArrowDown') { e.preventDefault(); move(active + 1); }
              else if (e.key === 'ArrowUp') { e.preventDefault(); move(active - 1); }
              else if (e.key === 'Enter') { e.preventDefault(); if (items[active] !== undefined) onPick(items[active]); }
              else if (e.key === 'Tab') { onClose(false); }
            }}
          />
          {found.isFetching && <Spinner size={14} />}
        </div>
      </div>
      <div ref={listRef} className="dropdown-list" role="listbox" aria-label={label}>
        {items.map((e, i) => (
          <div
            key={e ? e.id : 'none'}
            role="option"
            data-i={i}
            aria-selected={e ? e.id === current : false}
            className={`dropdown-item ${i === active ? 'active' : ''} ${e && e.id === current ? 'selected' : ''}`}
            onMouseMove={() => i !== active && setActive(i)}
            onMouseDown={(ev) => ev.preventDefault()}
            onClick={() => onPick(e)}
          >
            <span className="check">{e && e.id === current && <Icon name="check" size={14} />}</span>
            {e ? (
              <>
                <span className="ltr" style={{ minWidth: 48, fontWeight: 600 }}>{e.keu_id}</span>
                <span className="grow">{e.full_name}</span>
                {e.phone && <span className="muted small ltr">{e.phone}</span>}
                {e.deceased && <span className="chip mute">{t('deceased')}</span>}
              </>
            ) : (
              <span className="grow muted">{t('removeLink')}</span>
            )}
          </div>
        ))}
        {debounced.length < 2 && <div className="dropdown-empty">{t('searchEngineerHint')}</div>}
        {debounced.length >= 2 && !found.isFetching && rows.length === 0 && <div className="dropdown-empty">{t('noResults')}</div>}
        {rows.length === 20 && <div className="dropdown-empty small">{t('firstMatchesOnly')}</div>}
      </div>
    </div>,
    document.body,
  );
}
