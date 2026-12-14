import { LIST_PERMISSIONS } from '../lib/listPermissions';
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { useQueryClient } from '@tanstack/react-query';
import { ApiError, api, type Single } from '../lib/api';
import { useAuth } from '../lib/auth';
import { useI18n } from '../lib/i18n';
import { useLookups } from '../lib/lookups';
import { fold } from '../lib/text';
import type { LookupEntry, LookupType } from '../lib/types';
import { Field } from './controls';
import { Icon } from './Icon';
import { useEscapeLayer, useHost, useToast, zoomFactor } from './popups';

type Props = {
  label: ReactNode;
  type: LookupType;
  /** The chosen id as a string, '' for none. */
  value: string;
  onValue: (value: string) => void;
  required?: boolean;
  error?: string;
  /** Only entries that pass, e.g. sub-fields of the chosen field. */
  filter?: (e: LookupEntry) => boolean;
  /** parent_id for a new entry made from this picker. */
  parentId?: number | null;
  disabled?: boolean;
  fieldClass?: string;
  /** Text for "nothing chosen" (default "not set"); filters use "All". */
  emptyLabel?: string;
};

/**
 * A lookup field (a searchable drop-down). Click, Enter, F4 or Alt+Down opens
 * it; typing opens it with the typed text as the search. Search ignores
 * Arabic/Kurdish spelling differences (ي/ی, ك/ک, ه/ە). An optional field has
 * a "(none)" entry at the top, and Delete empties it.
 */
export function LookupPicker({ label, type, value, onValue, required, error, filter, parentId, disabled, fieldClass, emptyLabel }: Props) {
  const { t } = useI18n();
  const lookups = useLookups();
  const [open, setOpen] = useState<{ q: string } | null>(null);
  const anchor = useRef<HTMLButtonElement>(null);
  const shown = value ? lookups.label(type, Number(value)) : '';

  const close = (refocus = true) => {
    setOpen(null);
    if (refocus) anchor.current?.focus();
  };

  return (
    <Field label={label} required={required} error={error} className={fieldClass}>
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
            onClick={() => setOpen(open ? null : { q: '' })}
            onKeyDown={(e) => {
              if (e.key === 'F4' || e.key === 'Enter' || e.key === ' ' || (e.key === 'ArrowDown' && !e.ctrlKey)) { e.preventDefault(); setOpen({ q: '' }); return; }
              if ((e.key === 'Delete' || e.key === 'Backspace') && !required) { e.preventDefault(); onValue(''); return; }
              if (e.key.length === 1 && !e.ctrlKey && !e.altKey && !e.metaKey) { e.preventDefault(); setOpen({ q: e.key }); }
            }}
          >
            <span className={`value ${shown || emptyLabel ? '' : 'empty'}`}>{shown || emptyLabel || t('notSet')}</span>
            <Icon name="chevd" size={15} className="caret" />
          </button>
          {open && anchor.current && (
            <PickerDropdown
              anchor={anchor.current}
              type={type}
              current={value}
              initialQuery={open.q}
              optional={!required}
              emptyLabel={emptyLabel}
              filter={filter}
              parentId={parentId}
              label={typeof label === 'string' ? label : t('choose')}
              onPick={(v) => { onValue(v); close(); }}
              onClose={close}
            />
          )}
        </>
      )}
    </Field>
  );
}

const NONE = '__none__';

function PickerDropdown({ anchor, type, current, initialQuery, optional, emptyLabel, filter, parentId, label, onPick, onClose }: {
  anchor: HTMLElement; type: LookupType; current: string; initialQuery: string; optional: boolean; emptyLabel?: string;
  filter?: (e: LookupEntry) => boolean; parentId?: number | null; label: string;
  onPick: (v: string) => void; onClose: (refocus?: boolean) => void;
}) {
  const { doc: document } = useHost();
  const { t, name } = useI18n();
  const { can } = useAuth();
  const lookups = useLookups();
  const queryClient = useQueryClient();
  const toast = useToast();
  const box = useRef<HTMLDivElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const [q, setQ] = useState(initialQuery);
  const [adding, setAdding] = useState(false);
  useEscapeLayer(() => onClose());

  const all = lookups.list(type);
  const entries = useMemo(() => {
    const needle = fold(q);
    return all
      .filter((e) => (e.is_active || String(e.id) === current) && (filter ? filter(e) : true))
      .filter((e) => needle === '' || fold(e.name_ku).includes(needle) || fold(e.name_en ?? '').includes(needle));
    // filter is usually an inline function: the list only depends on the data, the search and the value.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [all, q, current]);

  /** Rows: "(none)" first for an optional field when not searching, then the entries. */
  const rows = useMemo(() => [...(optional && q === '' ? [NONE] : []), ...entries.map((e) => String(e.id))], [optional, q, entries]);
  const startAt = (list: string[]) => Math.max(0, q === '' ? list.indexOf(current || NONE) : 0);
  const [active, setActive] = useState(() => startAt(rows));

  // As wide as the field; a short list needs no search box.
  const pos = useDropdownPlacement(anchor, box, onClose, 180);
  const searchable = all.filter((e) => e.is_active).length > 8 || initialQuery !== '';

  // Scroll the highlighted row into view: only after keyboard moves, never on hover.
  const keyMove = useRef(true);
  useLayoutEffect(() => {
    if (!keyMove.current) return;
    keyMove.current = false;
    listRef.current?.querySelector<HTMLElement>(`[data-i="${active}"]`)?.scrollIntoView({ block: 'nearest' });
  }, [active, pos]);

  const move = (to: number) => {
    keyMove.current = true;
    setActive(Math.max(0, Math.min(rows.length - 1, to)));
  };

  const exact = entries.some((e) => fold(e.name_ku) === fold(q));
  const canAdd = can(LIST_PERMISSIONS[type]) && q.trim() !== '' && !exact;

  const add = async () => {
    setAdding(true);
    try {
      const r = await api.post<Single<LookupEntry>>(`/lookups/${type}`, { name_ku: q.trim(), ...(parentId ? { parent_id: parentId } : {}) });
      await queryClient.invalidateQueries({ queryKey: ['lookups'] });
      toast(t('addedToList'));
      onPick(String(r.data.id));
    } catch (e) {
      toast(e instanceof ApiError ? e.message : t('error'), 'bad');
    } finally {
      setAdding(false);
    }
  };

  const pick = (row: string | undefined) => {
    if (row === undefined) return;
    onPick(row === NONE ? '' : row);
  };

  const onKey = (e: React.KeyboardEvent) => {
    if (e.key === 'ArrowDown') { e.preventDefault(); move(active + 1); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); move(active - 1); }
    else if (e.key === 'PageDown') { e.preventDefault(); move(active + 8); }
    else if (e.key === 'PageUp') { e.preventDefault(); move(active - 8); }
    else if (e.key === 'Enter') { e.preventDefault(); if (rows[active] !== undefined) pick(rows[active]); else if (canAdd) void add(); }
    else if (e.key === 'Tab') { onClose(false); }
  };
  // Without a search box the list takes the keys.
  const placed = pos !== null;
  useEffect(() => { if (placed && !searchable) listRef.current?.focus(); }, [placed, searchable]);

  if (!pos) return null;
  return createPortal(
    <div ref={box} className="dropdown" style={{ left: pos.left, top: pos.top, bottom: pos.bottom, width: pos.width, maxHeight: pos.maxHeight }} role="dialog" aria-label={label}>
      {searchable && <div className="dropdown-search">
       <div className="search">
        <Icon name="search" size={15} />
        <input
          className="input"
          autoFocus
          value={q}
          placeholder={t('typeToSearch')}
          aria-label={t('search')}
          onChange={(e) => {
            const next = e.target.value;
            setQ(next);
            keyMove.current = true;
            setActive(0);
          }}
          onKeyDown={onKey}
        />
       </div>
      </div>}
      <div ref={listRef} className="dropdown-list" role="listbox" aria-label={label} tabIndex={searchable ? undefined : -1} onKeyDown={searchable ? undefined : onKey}>
        {rows.length === 0 && <div className="dropdown-empty">{t('noResults')}</div>}
        {rows.map((row, i) => {
          const e = row === NONE ? null : entries.find((x) => String(x.id) === row);
          const selected = row === (current || NONE);
          return (
            <div
              key={row}
              role="option"
              data-i={i}
              aria-selected={selected}
              className={`dropdown-item ${i === active ? 'active' : ''} ${selected ? 'selected' : ''}`}
              onMouseMove={() => i !== active && setActive(i)}
              onMouseDown={(ev) => ev.preventDefault()}
              onClick={() => pick(row)}
            >
              <span className="check">{selected && <Icon name="check" size={14} />}</span>
              {e ? (
                <>
                  <span className="grow">{name(e)}</span>
                  {!e.is_active && <span className="chip mute">{t('hidden')}</span>}
                </>
              ) : (
                <span className="grow muted">{emptyLabel ?? t('none')}</span>
              )}
            </div>
          );
        })}
      </div>
      {canAdd && (
        <button type="button" className="dropdown-add" onMouseDown={(ev) => ev.preventDefault()} onClick={() => void add()} disabled={adding}>
          <Icon name="plus" size={15} />
          {t('addToList')}: «{q.trim()}»
        </button>
      )}
    </div>,
    document.body,
  );
}

export type DropdownPos = { left: number; top?: number; bottom?: number; width: number; maxHeight: number };

/**
 * Places a drop-down under `anchor` (or above it when there is no room), inside
 * the dialog body the field is in, and closes it on a click outside or when
 * something behind it scrolls. Shared by LookupPicker and EngineerSearch.
 */
export function useDropdownPlacement(anchor: HTMLElement, box: React.RefObject<HTMLDivElement | null>, onClose: (refocus?: boolean) => void, minWidth = 300): DropdownPos | null {
  const { win: window, doc: document } = useHost();
  const [pos, setPos] = useState<DropdownPos | null>(null);
  // Place the list under the field (or above it when there is no room), inside the window.
  useLayoutEffect(() => {
    const place = () => {
      const r = anchor.getBoundingClientRect();
      const width = Math.max(r.width, minWidth);
      const rtl = document.documentElement.dir === 'rtl';
      let left = rtl ? r.right - width : r.left;
      left = Math.min(Math.max(8, left), window.innerWidth - width - 8);
      // Stay inside the dialog the field is in (or the window), and keep the list short.
      const frame = (anchor.closest('.dialog-body') ?? anchor.closest('.dialog'))?.getBoundingClientRect();
      const floor = frame ? Math.min(frame.bottom, window.innerHeight) : window.innerHeight;
      const ceil = frame ? Math.max(frame.top, 0) : 0;
      const below = floor - r.bottom - 12;
      const above = r.top - ceil - 12;
      const maxHeight = Math.min(320, Math.max(below, above));
      const down = below >= 220 || below >= above;
      const z = zoomFactor(document);
      setPos({
        left: left / z, width: width / z, maxHeight: maxHeight / z,
        ...(down ? { top: (r.bottom + 4) / z } : { bottom: (window.innerHeight - r.top + 4) / z }),
      });
    };
    place();
    window.addEventListener('resize', place);
    return () => window.removeEventListener('resize', place);
  }, [anchor, window, document]);

  // Close on a click outside, or when something behind it scrolls (the field would move away).
  useLayoutEffect(() => {
    const down = (e: MouseEvent) => {
      if (!box.current?.contains(e.target as Node) && !anchor.contains(e.target as Node)) onClose(false);
    };
    const scroll = (e: Event) => {
      if (!box.current?.contains(e.target as Node)) onClose(false);
    };
    window.addEventListener('mousedown', down, true);
    window.addEventListener('scroll', scroll, true);
    return () => {
      window.removeEventListener('mousedown', down, true);
      window.removeEventListener('scroll', scroll, true);
    };
  }, [anchor, onClose, window]);

  return pos;
}
