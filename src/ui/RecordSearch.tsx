import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { useQuery } from '@tanstack/react-query';
import { useI18n } from '../lib/i18n';
import { Field, Spinner } from './controls';
import { Icon, type IconName } from './Icon';
import { useDropdownPlacement } from './LookupPicker';
import { useEscapeLayer, useHost } from './popups';

/** One row found by the server search: an id, and how it shows. */
export type Found = { id: number };

export type RecordSearchProps<T extends Found> = {
  label: ReactNode;
  /** The chosen record id, or null. */
  value: number | null;
  /** How the chosen record shows in the closed box. */
  shown?: ReactNode;
  onPick: (row: T | null) => void;
  required?: boolean;
  error?: string;
  hint?: string;
  /** Text to search for when the list opens empty. */
  suggest?: string | null;
  disabled?: boolean;
  fieldClass?: string;
  icon: IconName;
  placeholder: string;
  /** Shown under the box while fewer than 2 letters are typed. */
  typeHint: string;
  /** Cache key of the search, e.g. 'engineers'. */
  queryKey: string;
  /** Asks the server for at most 20 matches. */
  search: (q: string) => Promise<T[]>;
  /** One row of the list. */
  item: (row: T, q: string) => ReactNode;
  width?: number;
};

const LIMIT = 20;

/**
 * Picks one record out of a list too big to load up front (engineers,
 * bureaus). Looks like a lookup field, but asks the server as you type and
 * shows the first 20 matches.
 */
export function RecordSearch<T extends Found>(props: RecordSearchProps<T>) {
  const { label, value, shown, onPick, required, error, hint, suggest, disabled, fieldClass, icon, placeholder } = props;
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
              if ((e.key === 'Delete' || e.key === 'Backspace') && !required) { e.preventDefault(); onPick(null); return; }
              if (e.key.length === 1 && !e.ctrlKey && !e.altKey && !e.metaKey) { e.preventDefault(); setOpen({ q: e.key }); }
            }}
          >
            {value && shown ? <span className="value row" style={{ gap: 8 }}>{shown}</span> : <span className="value empty">{placeholder}</span>}
            <Icon name={icon} size={15} className="caret" />
          </button>
          {open && anchor.current && (
            <SearchDropdown
              {...props}
              anchor={anchor.current}
              initialQuery={open.q}
              optional={!required && value !== null}
              listLabel={typeof label === 'string' ? label : t('search')}
              choose={(row) => { onPick(row); close(); }}
              onClose={close}
            />
          )}
        </>
      )}
    </Field>
  );
}

function SearchDropdown<T extends Found>({ anchor, value: current, initialQuery, optional, listLabel: label, choose: onPick, onClose, queryKey, search, item, placeholder, typeHint, width = 420 }: RecordSearchProps<T> & {
  anchor: HTMLElement; initialQuery: string; optional: boolean; listLabel: string;
  choose: (row: T | null) => void; onClose: (refocus?: boolean) => void;
}) {
  const { doc: document } = useHost();
  const { t } = useI18n();
  const box = useRef<HTMLDivElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const [q, setQ] = useState(initialQuery);
  const [debounced, setDebounced] = useState(initialQuery.trim());
  const [active, setActive] = useState(0);
  useEscapeLayer(() => onClose());
  const pos = useDropdownPlacement(anchor, box, onClose, width);

  useEffect(() => {
    const id = setTimeout(() => setDebounced(q.trim()), 250);
    return () => clearTimeout(id);
  }, [q]);

  const found = useQuery({
    queryKey: [queryKey, 'search', debounced],
    enabled: debounced.length >= 2,
    queryFn: () => search(debounced),
    staleTime: 60_000,
  });
  const rows = debounced.length >= 2 ? found.data ?? [] : [];
  const items: (T | null)[] = [...(optional ? [null] : []), ...rows];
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
            placeholder={placeholder}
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
            {e ? item(e, debounced) : (
              <span className="grow muted">{t('removeLink')}</span>
            )}
          </div>
        ))}
        {debounced.length < 2 && <div className="dropdown-empty">{typeHint}</div>}
        {debounced.length >= 2 && !found.isFetching && rows.length === 0 && <div className="dropdown-empty">{t('noResults')}</div>}
        {rows.length === LIMIT && <div className="dropdown-empty small">{t('firstMatchesOnly')}</div>}
      </div>
    </div>,
    document.body,
  );
}
