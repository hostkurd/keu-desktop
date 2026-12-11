import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { ApiError, api, type Single } from '../lib/api';
import { useAuth } from '../lib/auth';
import { useI18n } from '../lib/i18n';
import { useLookups } from '../lib/lookups';
import { fold } from '../lib/text';
import type { LookupEntry, LookupType } from '../lib/types';
import { Button, Field } from './controls';
import { Icon } from './Icon';
import { Dialog, useToast } from './popups';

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
};

/**
 * A lookup field: the chosen name, then buttons to search (F4), clear and
 * add a new entry to the list. Search ignores Arabic/Kurdish spelling
 * differences (ي/ی, ك/ک, ه/ە).
 */
export function LookupPicker({ label, type, value, onValue, required, error, filter, parentId, disabled, fieldClass }: Props) {
  const { t } = useI18n();
  const lookups = useLookups();
  const [open, setOpen] = useState(false);
  const shown = value ? lookups.label(type, Number(value)) : '';

  return (
    <Field label={label} required={required} error={error} className={fieldClass}>
      {(id) => (
        <>
          <div className={`picker ${error ? 'invalid' : ''}`} style={disabled ? { background: 'var(--soft)' } : undefined}>
            <button
              id={id}
              type="button"
              className={`value ${shown ? '' : 'empty'}`}
              disabled={disabled}
              onClick={() => setOpen(true)}
              onKeyDown={(e) => {
                if (e.key === 'F4' || e.key === 'ArrowDown') { e.preventDefault(); setOpen(true); }
                if (e.key === 'Delete' || e.key === 'Backspace') onValue('');
              }}
              title={`${t('choose')} (F4)`}
            >
              {shown || t('notSet')}
            </button>
            {!disabled && (
              <>
                <button type="button" className="pb" aria-label={t('choose')} title={`${t('choose')} (F4)`} onClick={() => setOpen(true)}><Icon name="search" /></button>
                <button type="button" className="pb" aria-label={t('clear')} title={t('clear')} style={{ color: 'var(--c-red)' }} disabled={!value} onClick={() => onValue('')}><Icon name="x" /></button>
              </>
            )}
          </div>
          {open && (
            <PickerDialog
              title={label}
              type={type}
              current={value}
              filter={filter}
              parentId={parentId}
              onPick={(v) => { onValue(v); setOpen(false); }}
              onClose={() => setOpen(false)}
            />
          )}
        </>
      )}
    </Field>
  );
}

function PickerDialog({ title, type, current, filter, parentId, onPick, onClose }: {
  title: ReactNode; type: LookupType; current: string; filter?: (e: LookupEntry) => boolean; parentId?: number | null;
  onPick: (v: string) => void; onClose: () => void;
}) {
  const { t, name } = useI18n();
  const { can } = useAuth();
  const lookups = useLookups();
  const queryClient = useQueryClient();
  const toast = useToast();
  const [q, setQ] = useState('');
  const [active, setActive] = useState(0);
  const [adding, setAdding] = useState(false);
  const listRef = useRef<HTMLDivElement>(null);

  const entries = useMemo(() => {
    const needle = fold(q);
    return lookups.list(type)
      .filter((e) => (e.is_active || String(e.id) === current) && (filter ? filter(e) : true))
      .filter((e) => needle === '' || fold(e.name_ku).includes(needle) || fold(e.name_en ?? '').includes(needle));
  }, [lookups, type, filter, q, current]);

  useEffect(() => {
    const i = entries.findIndex((e) => String(e.id) === current);
    setActive(i >= 0 && q === '' ? i : 0);
  }, [entries, current, q]);
  useEffect(() => {
    listRef.current?.querySelector<HTMLElement>(`[data-i="${active}"]`)?.scrollIntoView({ block: 'nearest' });
  }, [active]);

  const exact = entries.some((e) => fold(e.name_ku) === fold(q));
  const canAdd = can('lookups.manage') && q.trim() !== '' && !exact;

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

  return (
    <Dialog
      title={<>{t('choose')}: {title}</>}
      width={440}
      onClose={onClose}
      footer={
        <>
          {canAdd && (
            <button type="button" className="row" style={{ border: 'none', background: 'none', color: 'var(--accent)', cursor: 'pointer', fontSize: 12.5 }} onClick={add} disabled={adding}>
              <Icon name="plus" size={15} />
              {t('addToList')}: «{q.trim()}»
            </button>
          )}
          <span className="grow" />
          <Button onClick={onClose}>{t('cancel')}</Button>
          <Button variant="primary" disabled={!entries[active]} onClick={() => entries[active] && onPick(String(entries[active].id))}>{t('choose')}</Button>
        </>
      }
    >
      <div className="search" style={{ marginBottom: 10 }}>
        <Icon name="search" />
        <input
          className="input"
          value={q}
          placeholder={t('search')}
          aria-label={t('search')}
          onChange={(e) => setQ(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'ArrowDown') { e.preventDefault(); setActive((a) => Math.min(entries.length - 1, a + 1)); }
            if (e.key === 'ArrowUp') { e.preventDefault(); setActive((a) => Math.max(0, a - 1)); }
            if (e.key === 'Enter') { e.preventDefault(); if (entries[active]) onPick(String(entries[active].id)); else if (canAdd) add(); }
          }}
        />
      </div>
      <div ref={listRef} role="listbox" aria-label={String(title)} style={{ border: '1px solid var(--line)', borderRadius: 8, height: 280, overflow: 'auto', padding: 4 }}>
        {entries.length === 0 && <div className="empty">{t('noResults')}</div>}
        {entries.map((e, i) => (
          <button
            key={e.id}
            type="button"
            role="option"
            data-i={i}
            aria-selected={i === active}
            onMouseEnter={() => setActive(i)}
            onClick={() => onPick(String(e.id))}
            className="row"
            style={{ width: '100%', padding: '7px 10px', border: 'none', borderRadius: 6, cursor: 'pointer', textAlign: 'start', background: i === active ? 'var(--row-selected)' : 'none', fontWeight: String(e.id) === current ? 700 : 400 }}
          >
            <span className="grow">{name(e)}</span>
            {e.name_en && <span className="muted small ltr">{e.name_en}</span>}
            {!e.is_active && <span className="chip mute">{t('hidden')}</span>}
          </button>
        ))}
      </div>
      <div className="muted small" style={{ marginTop: 8 }}>{t('pickerHelp')}</div>
    </Dialog>
  );
}
