import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { ApiError, api, type Single } from '../../lib/api';
import { useAuth } from '../../lib/auth';
import { fieldError } from '../../lib/errors';
import { useI18n } from '../../lib/i18n';
import type { LookupEntry } from '../../lib/types';
import { Button, Chip, Empty, Segmented, Spinner, TextField, Field } from '../../ui/controls';
import { DataTable, type Column } from '../../ui/DataTable';
import { Icon } from '../../ui/Icon';
import { Dialog, Menu, useMenu, useToast } from '../../ui/popups';

/**
 * Document types (Support letter, National ID card...). A type can be for
 * bureaus, engineers or projects only, and keeps a few words: a document
 * without a type whose title has one of them gets the type when the old data
 * is imported. Types are switched off, never deleted. Needs lists.document-types.
 */

type Whose = '' | 'bureau' | 'engineer' | 'project';

export function DocTypesDialog({ onClose }: { onClose: () => void }) {
  const { t, name } = useI18n();
  const { can } = useAuth();
  const menu = useMenu();
  const toast = useToast();
  const queryClient = useQueryClient();
  const manage = can('lists.document-types');
  const [showOff, setShowOff] = useState(false);
  const [editing, setEditing] = useState<{ entry: LookupEntry | null } | null>(null);
  const data = useQuery({
    queryKey: ['lookup-admin', 'document-categories'],
    queryFn: () => api.get<Single<LookupEntry[]>>('/lookups/document-categories', { include_inactive: 1 }).then((r) => r.data),
  });
  const rows = (data.data ?? []).filter((e) => showOff || e.is_active);
  const refresh = async () => {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: ['lookup-admin', 'document-categories'] }),
      queryClient.invalidateQueries({ queryKey: ['lookups'] }),
    ]);
  };
  const toggle = async (e: LookupEntry) => {
    try {
      await api.put(`/lookups/document-categories/${e.id}`, { is_active: !e.is_active });
      await refresh();
    } catch (err) {
      toast(err instanceof ApiError ? err.message : t('error'), 'bad');
    }
  };
  const whose = (w: LookupEntry['applies_to']) => (w === 'bureau' ? t('bureaus') : w === 'engineer' ? t('engineers') : w === 'project' ? t('projects') : t('dmForAll'));

  const columns: Column<LookupEntry>[] = [
    { key: 'name', label: t('dmDocType'), width: '34%', render: (e) => <span className="row" style={{ gap: 8 }}><Icon name="tag" size={14} className="c-blue" />{name(e)}</span> },
    { key: 'whose', label: t('dmWhose'), width: '18%', render: (e) => whose(e.applies_to) },
    { key: 'words', label: t('dmWords'), width: '32%', render: (e) => <span className="muted ellipsis">{(e.keywords ?? '').split(',').map((w) => w.trim()).filter(Boolean).join(' · ')}</span> },
    { key: 'state', label: t('status'), width: '16%', render: (e) => (e.is_active ? <Chip tone="ok">{t('active')}</Chip> : <Chip tone="mute">{t('inactiveEntry')}</Chip>) },
  ];

  return (
    <Dialog title={t('dmTypesTitle')} subtitle={t('dmTypesHint')} icon="tag" width={900} height={600} onClose={onClose}
      footer={<>
        <label className="row small muted" style={{ gap: 6, cursor: 'pointer' }}>
          <input type="checkbox" checked={showOff} onChange={(e) => setShowOff(e.target.checked)} />{t('showInactive')}
        </label>
        <span className="grow" />
        {!manage && <Chip tone="info">{t('readOnly')}</Chip>}
        <Button variant="primary" onClick={onClose}>{t('close')}</Button>
      </>}>
      <div className="col" style={{ height: '100%', minHeight: 0 }}>
        <div className="row" style={{ gap: 8, marginBottom: 10 }}>
          <Button icon="plus" variant="primary" disabled={!manage} onClick={() => setEditing({ entry: null })}>{t('dmTypeNew')}</Button>
          <span className="grow" />
          <span className="muted small">{rows.length}</span>
        </div>
        {data.isLoading ? <Spinner /> : rows.length === 0 ? <Empty>{t('dmNoTypes')}</Empty> : (
          <div style={{ display: 'flex', flex: '1 1 auto', minHeight: 120, border: '1px solid var(--line-2)', borderRadius: 8, overflow: 'hidden' }}>
            <DataTable columns={columns} rows={rows} rowKey={(e) => e.id} label={t('dmTypesTitle')} dim={(e) => !e.is_active}
              onOpen={(e) => manage && setEditing({ entry: e })}
              onContextMenu={(e, x, y) => menu.open({ x, y, head: name(e), items: [
                { label: t('edit'), icon: 'edit', disabled: !manage, onSelect: () => setEditing({ entry: e }) },
                { label: e.is_active ? t('switchOff') : t('switchOn'), icon: e.is_active ? 'pause' : 'check', disabled: !manage, onSelect: () => void toggle(e) },
              ] })} />
          </div>
        )}
      </div>
      <Menu state={menu.state} onClose={menu.close} />
      {editing && <TypeDialog entry={editing.entry} onSaved={refresh} onClose={() => setEditing(null)} />}
    </Dialog>
  );
}

function TypeDialog({ entry, onSaved, onClose }: { entry: LookupEntry | null; onSaved: () => Promise<void>; onClose: () => void }) {
  const { t } = useI18n();
  const toast = useToast();
  const [ku, setKu] = useState(entry?.name_ku ?? '');
  const [en, setEn] = useState(entry?.name_en ?? '');
  const [whose, setWhose] = useState<Whose>(entry?.applies_to ?? '');
  const [words, setWords] = useState(entry?.keywords ?? '');
  const [sort, setSort] = useState(String(entry?.sort_order ?? 0));
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const save = async () => {
    setBusy(true);
    try {
      const body = { name_ku: ku, name_en: en || null, applies_to: whose || null, keywords: words.trim() || null, sort_order: Number(sort) || 0 };
      if (entry) await api.put(`/lookups/document-categories/${entry.id}`, body);
      else await api.post('/lookups/document-categories', body);
      await onSaved();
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
    <Dialog title={entry ? t('dmTypeEdit') : t('dmTypeNew')} icon="tag" width={560} closeOnOverlay={false} onClose={onClose}
      onKeyDown={(e) => { if (e.key === 'Enter' && e.ctrlKey && ku.trim()) void save(); }}
      footer={<><span className="grow" /><Button onClick={onClose}>{t('cancel')}</Button><Button variant="primary" icon="check" busy={busy} disabled={!ku.trim()} onClick={() => void save()}>{t('save')}</Button></>}>
      <div className="form-grid cols-2">
        <TextField label={t('nameKu')} required value={ku} onValue={setKu} error={errors.name_ku} fieldClass="span-2" autoFocus />
        <TextField label={t('nameEn')} value={en} onValue={setEn} error={errors.name_en} ltr fieldClass="span-2" />
        <Field label={t('dmWhose')} error={errors.applies_to} className="span-2">
          {() => <Segmented value={whose} onValue={setWhose} label={t('dmWhose')} options={[
            { value: '', label: t('dmForAll') }, { value: 'bureau', label: t('bureaus') }, { value: 'engineer', label: t('engineers') }, { value: 'project', label: t('projects') },
          ]} />}
        </Field>
        <TextField label={t('dmWords')} value={words} onValue={setWords} error={errors.keywords} hint={t('dmWordsHint')} fieldClass="span-2" />
        <TextField label={t('sortOrder')} value={sort} onValue={(v) => setSort(v.replace(/[^\d-]/g, ''))} error={errors.sort_order} ltr />
      </div>
    </Dialog>
  );
}
