import { createContext, useCallback, useContext, useMemo, useState, type ReactNode } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { ApiError, api, type Single } from '../lib/api';
import { useAuth } from '../lib/auth';
import { useI18n } from '../lib/i18n';
import { fieldError } from '../lib/errors';
import type { LookupEntry } from '../lib/types';
import { Button, Chip, Empty, Spinner, TextField } from '../ui/controls';
import { DataTable, type Column } from '../ui/DataTable';
import { Icon } from '../ui/Icon';
import { Dialog, Menu, SectionTitle, useMenu, useToast } from '../ui/popups';

/**
 * Fields and specialisations: the main engineering fields and the
 * specialisations (sub-fields) under each one. The engineer form offers a
 * field's specialisations once the field is chosen. Entries are never deleted:
 * switching one off hides it in forms and keeps it on old records.
 * Changing needs lookups.manage; everyone else sees the lists read-only.
 */

type Open = (fieldId?: number) => void;
const FieldsDialogContext = createContext<Open>(() => {});

export function useFieldsDialog() {
  return useContext(FieldsDialogContext);
}

export function FieldsDialogProvider({ children }: { children: ReactNode }) {
  const [open, setOpen] = useState<{ field?: number } | null>(null);
  const show = useCallback<Open>((field) => setOpen({ field }), []);
  return (
    <FieldsDialogContext.Provider value={show}>
      {children}
      {open && <FieldsDialog first={open.field} onClose={() => setOpen(null)} />}
    </FieldsDialogContext.Provider>
  );
}

type Editing = { entry: LookupEntry | null; parentId: number | null };

function FieldsDialog({ first, onClose }: { first?: number; onClose: () => void }) {
  const { t, name, number } = useI18n();
  const { can } = useAuth();
  const menu = useMenu();
  const toast = useToast();
  const queryClient = useQueryClient();
  const manage = can('lookups.manage');
  const [q, setQ] = useState('');
  const [selected, setSelected] = useState<number | null>(first ?? null);
  const [showOff, setShowOff] = useState(false);
  const [editing, setEditing] = useState<Editing | null>(null);

  const data = useQuery({
    queryKey: ['lookup-admin', 'fields'],
    queryFn: () => api.get<Single<LookupEntry[]>>('/lookups/fields', { include_inactive: 1 }).then((r) => r.data),
  });
  const all = data.data ?? [];
  const mains = useMemo(() => all.filter((f) => !f.parent_id), [all]);
  const subsOf = (id: number) => all.filter((f) => f.parent_id === id);
  const shownMains = mains.filter((f) => (showOff || f.is_active) && (!q || `${f.name_ku} ${f.name_en ?? ''}`.toLowerCase().includes(q.toLowerCase())));
  const field = mains.find((f) => f.id === selected) ?? shownMains[0] ?? null;
  const subs = field ? subsOf(field.id).filter((f) => showOff || f.is_active) : [];

  const refresh = async () => {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: ['lookup-admin', 'fields'] }),
      queryClient.invalidateQueries({ queryKey: ['lookups'] }),
    ]);
  };
  const toggle = async (e: LookupEntry) => {
    try {
      await api.put(`/lookups/fields/${e.id}`, { is_active: !e.is_active });
      await refresh();
      toast(e.is_active ? t('switchOff') : t('switchOn'));
    } catch (err) {
      toast(err instanceof ApiError ? err.message : t('error'), 'bad');
    }
  };

  const columns: Column<LookupEntry>[] = [
    { key: 'ku', label: t('nameKu'), width: '44%', render: (e) => <span className="row" style={{ gap: 8 }}><Icon name="tag" size={14} className="c-blue" />{e.name_ku}</span> },
    { key: 'en', label: t('nameEn'), width: '36%', render: (e) => e.name_en || <span className="muted">—</span> },
    { key: 'state', label: t('status'), width: '20%', render: (e) => (e.is_active ? <Chip tone="ok">{t('active')}</Chip> : <Chip tone="mute">{t('inactiveEntry')}</Chip>) },
  ];

  return (
    <Dialog title={t('fieldsAndSpecs')} subtitle={t('fieldsAndSpecsHint')} icon="grad" width={980} height={640} bare onClose={onClose}
      footer={<>
        <label className="row small muted" style={{ gap: 6, cursor: 'pointer' }}>
          <input type="checkbox" checked={showOff} onChange={(e) => setShowOff(e.target.checked)} />{t('showInactive')}
        </label>
        <span className="grow" />
        {!manage && <Chip tone="info">{t('readOnly')}</Chip>}
        <Button variant="primary" onClick={onClose}>{t('close')}</Button>
      </>}>
      <nav className="side-nav" style={{ width: 290, gap: 6 }}>
        <div className="row" style={{ gap: 6 }}>
          <div className="search grow"><Icon name="search" size={15} /><input className="input" value={q} onChange={(e) => setQ(e.target.value)} placeholder={t('search')} /></div>
        </div>
        <div className="pane-title" style={{ padding: '6px 4px 2px' }}><span className="grow">{t('mainFields')}</span><span className="muted small">{number(shownMains.length)}</span></div>
        <div className="col" style={{ gap: 2, overflow: 'auto', flex: 1, minHeight: 0 }}>
          {data.isLoading && <Spinner />}
          {shownMains.map((f) => {
            const n = subsOf(f.id).filter((s) => s.is_active).length;
            return (
              <button key={f.id} type="button" className={`nav ${field?.id === f.id ? 'on' : ''}`} style={{ opacity: f.is_active ? 1 : 0.55 }}
                onClick={() => setSelected(f.id)}
                onDoubleClick={() => manage && setEditing({ entry: f, parentId: null })}
                onContextMenu={(ev) => {
                  ev.preventDefault();
                  setSelected(f.id);
                  menu.open({ x: ev.clientX, y: ev.clientY, head: name(f), items: [
                    { label: t('openEdit'), icon: 'edit', disabled: !manage, onSelect: () => setEditing({ entry: f, parentId: null }) },
                    { label: t('addSpecialisation'), icon: 'plus', disabled: !manage, onSelect: () => setEditing({ entry: null, parentId: f.id }) },
                    { separator: true },
                    { label: f.is_active ? t('switchOff') : t('switchOn'), icon: f.is_active ? 'pause' : 'check', disabled: !manage, onSelect: () => void toggle(f) },
                  ] });
                }}>
                <Icon name="grad" size={16} />
                <span className="grow">{name(f)}</span>
                {n > 0 && <span className="muted" style={{ fontSize: 11.5 }}>{number(n)}</span>}
              </button>
            );
          })}
        </div>
        <Button icon="plus" disabled={!manage} onClick={() => setEditing({ entry: null, parentId: null })}>{t('addMainField')}</Button>
      </nav>
      <div className="side-main fill">
        {field ? (
          <>
            <SectionTitle icon="grad" title={<span className="row" style={{ gap: 8 }}>{name(field)}{!field.is_active && <Chip tone="mute">{t('inactiveEntry')}</Chip>}</span>}
              hint={field.name_en && field.name_ku !== name(field) ? field.name_ku : field.name_en ?? undefined} />
            <div className="row" style={{ gap: 8, marginBottom: 10 }}>
              <Button icon="plus" variant="primary" disabled={!manage} onClick={() => setEditing({ entry: null, parentId: field.id })}>{t('addSpecialisation')}</Button>
              <Button icon="edit" disabled={!manage} onClick={() => setEditing({ entry: field, parentId: null })}>{t('edit')}</Button>
              <span className="grow" />
              <span className="muted small">{number(subs.length)} {t('specialisations')}</span>
            </div>
            {subs.length === 0 ? <Empty>{t('noSpecialisations')}</Empty> : (
              <div style={{ display: 'flex', flex: '1 1 auto', minHeight: 120, border: '1px solid var(--line-2)', borderRadius: 8, overflow: 'hidden' }}>
                <DataTable columns={columns} rows={subs} rowKey={(e) => e.id} label={t('specialisations')} dim={(e) => !e.is_active}
                  onOpen={(e) => manage && setEditing({ entry: e, parentId: field.id })}
                  onContextMenu={(e, x, y) => menu.open({ x, y, head: name(e), items: [
                    { label: t('openEdit'), icon: 'edit', disabled: !manage, onSelect: () => setEditing({ entry: e, parentId: field.id }) },
                    { label: e.is_active ? t('switchOff') : t('switchOn'), icon: e.is_active ? 'pause' : 'check', disabled: !manage, onSelect: () => void toggle(e) },
                  ] })} />
              </div>
            )}
          </>
        ) : <div className="empty">{data.isLoading ? <Spinner /> : t('selectARow')}</div>}
      </div>
      <Menu state={menu.state} onClose={menu.close} />
      {editing && <EntryDialog editing={editing} parent={editing.parentId ? mains.find((f) => f.id === editing.parentId) ?? null : null}
        onSaved={async (saved) => { await refresh(); if (!saved.parent_id) setSelected(saved.id); }} onClose={() => setEditing(null)} />}
    </Dialog>
  );
}

function EntryDialog({ editing, parent, onSaved, onClose }: { editing: Editing; parent: LookupEntry | null; onSaved: (e: LookupEntry) => Promise<void>; onClose: () => void }) {
  const { t, name } = useI18n();
  const toast = useToast();
  const e = editing.entry;
  const [ku, setKu] = useState(e?.name_ku ?? '');
  const [en, setEn] = useState(e?.name_en ?? '');
  const [sort, setSort] = useState(String(e?.sort_order ?? 0));
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const isSub = editing.parentId !== null;

  const save = async () => {
    setBusy(true);
    try {
      const body = { name_ku: ku, name_en: en || null, sort_order: Number(sort) || 0, ...(isSub ? { parent_id: editing.parentId } : {}) };
      const r = e ? await api.put<Single<LookupEntry>>(`/lookups/fields/${e.id}`, body) : await api.post<Single<LookupEntry>>('/lookups/fields', body);
      await onSaved(r.data);
      toast(t('saved'));
      onClose();
    } catch (err) {
      if (err instanceof ApiError && err.status === 422) {
        const found: Record<string, string> = {};
        for (const key of Object.keys(err.errors)) found[key] = fieldError(err.field(key) ?? '', t);
        setErrors(found);
      } else if (err instanceof ApiError && err.status === 409) setErrors({ name_ku: err.message });
      else toast(err instanceof ApiError ? err.message : t('error'), 'bad');
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog title={e ? t('edit') : isSub ? t('addSpecialisation') : t('addMainField')} subtitle={parent ? `${t('field')}: ${name(parent)}` : undefined}
      icon={isSub ? 'tag' : 'grad'} width={520} closeOnOverlay={false} onClose={onClose}
      footer={<><span className="grow" /><Button onClick={onClose}>{t('cancel')}</Button><Button variant="primary" icon="check" busy={busy} disabled={!ku.trim()} onClick={() => void save()}>{t('save')}</Button></>}>
      <div className="form-grid cols-2">
        <TextField label={t('nameKu')} required value={ku} onValue={setKu} error={errors.name_ku} fieldClass="span-2" />
        <TextField label={t('nameEn')} value={en} onValue={setEn} error={errors.name_en} ltr fieldClass="span-2" />
        <TextField label={t('sortOrder')} value={sort} onValue={(v) => setSort(v.replace(/[^\d-]/g, ''))} error={errors.sort_order} ltr />
      </div>
    </Dialog>
  );
}
