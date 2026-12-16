import { useEffect, useMemo, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { ApiError, api, type Single } from '../../lib/api';
import { useI18n } from '../../lib/i18n';
import { useLookups } from '../../lib/lookups';
import { Button, Chip, Empty, Spinner } from '../../ui/controls';
import { Icon, type IconName } from '../../ui/Icon';
import { Dialog, useToast } from '../../ui/popups';
import { PurgeConfirm, looseKey, useDeletedActions, useFolderCheck, type FolderItem, type FolderStatus } from './DocTools';
import { docsKey, ownerFolder, sizeText, type OwnerRef } from './docs';

type Tab = 'all' | 'listed' | 'deleted' | 'loose';

/**
 * Everything in the owner's S3 folder, each file with its status:
 * - in the list (a document; or the kept original of an edited one),
 * - deleted (still in S3: restore it, or delete it for good, S3 file too),
 * - not in the list (the old app saved some files without a database row:
 *   add them, each with a type).
 * The four tiles at the top are also the filters.
 */
export function CheckS3Dialog({ owner, onClose, canDelete = true }: { owner: OwnerRef; onClose: () => void; canDelete?: boolean }) {
  const { t, number, name } = useI18n();
  const lookups = useLookups();
  const toast = useToast();
  const queryClient = useQueryClient();
  const check = useFolderCheck(owner, true);
  const items: FolderItem[] = useMemo(() => check.data?.items ?? (check.data?.files ?? []).map((f) => ({ ...f, status: 'loose' as const, document_id: null, title: null })), [check.data]);
  const count = (s: Tab) => (s === 'all' ? items.length : items.filter((i) => is(i.status, s)).length);
  const [tab, setTab] = useState<Tab | null>(null);
  // Open on the files that need something: not in the list, else deleted, else all.
  useEffect(() => {
    if (tab === null && check.data) setTab(count('loose') ? 'loose' : count('deleted') ? 'deleted' : 'all');
  }, [check.data]); // eslint-disable-line react-hooks/exhaustive-deps
  const shown = items.filter((i) => is(i.status, tab ?? 'all'));
  const [ticked, setTicked] = useState<Set<string>>(new Set());
  const [types, setTypes] = useState<Record<string, string>>({});
  const [forAll, setForAll] = useState('');
  const [busy, setBusy] = useState(false);
  const [purging, setPurging] = useState<number[] | null>(null);
  const del = useDeletedActions(owner);
  const typeList = lookups.list('document-categories').filter((c) => c.is_active !== false && (!c.applies_to || c.applies_to === owner.owner));
  const typeOf = (i: FolderItem) => types[i.key] ?? (i.category_id ? String(i.category_id) : '');
  const typeName = (id: number | null) => name(lookups.list('document-categories').find((c) => c.id === id));

  const chosen = shown.filter((i) => ticked.has(i.key));
  const looseChosen = chosen.filter((i) => i.status === 'loose');
  const deletedIds = [...new Set(chosen.filter((i) => i.status === 'deleted' && i.document_id).map((i) => i.document_id as number))];
  const tickable = shown.filter((i) => i.status === 'loose' || i.status === 'deleted');
  const allOn = tickable.length > 0 && tickable.every((i) => ticked.has(i.key));

  const pick = (next: Tab) => {
    setTab(next);
    // Files not in the list start ticked; deleted files are picked one by one.
    setTicked(new Set(next === 'loose' ? items.filter((i) => i.status === 'loose').map((i) => i.key) : []));
    setForAll('');
  };
  useEffect(() => {
    if (tab === 'loose') setTicked(new Set(items.filter((i) => i.status === 'loose').map((i) => i.key)));
  }, [tab === 'loose', items]); // eslint-disable-line react-hooks/exhaustive-deps

  const toggle = (key: string) => setTicked((s) => { const n = new Set(s); if (n.has(key)) n.delete(key); else n.add(key); return n; });
  const applyAll = (v: string) => {
    setForAll(v);
    if (v === '') return;
    setTypes((cur) => ({ ...cur, ...Object.fromEntries(looseChosen.map((i) => [i.key, v === 'none' ? '' : v])) }));
  };

  const add = async () => {
    setBusy(true);
    try {
      const r = await api.post<Single<{ added: number }>>('/documents/scan', {
        [`${owner.owner}_id`]: owner.id,
        files: looseChosen.map((i) => ({ key: i.key, category_id: typeOf(i) ? Number(typeOf(i)) : null })),
      });
      await Promise.all([queryClient.invalidateQueries({ queryKey: docsKey(owner) }), queryClient.invalidateQueries({ queryKey: looseKey(owner) })]);
      toast(`${number(r.data.added)} ${t('csAdded')}`);
      setTicked(new Set());
    } catch (err) {
      toast(err instanceof ApiError ? err.message : t('error'), 'bad');
    } finally {
      setBusy(false);
    }
  };
  const restore = async () => { await del.restore(deletedIds); setTicked(new Set()); };
  const purge = async (ids: number[]) => { await del.purge(ids); setTicked(new Set()); };

  const error = check.error ? (check.error.message.includes('s3:ListBucket') ? t('csNoList') : check.error.message) : null;
  const emptyText = tab === 'loose' ? t('csNone') : tab === 'deleted' ? t('dlNone') : tab === 'listed' ? t('csNoneListed') : t('csEmpty');

  return (
    <Dialog className="im-dialog" icon="folder" iconTone="blue" title={t('dmCheckS3')} subtitle={<span className="ltr small">{ownerFolder(owner)}</span>} width={1040} height={680} onClose={onClose}
      footer={<>
        {tab === 'loose' && looseChosen.length > 0 && (
          <span className="row small" style={{ gap: 8 }}>
            <span className="muted nowrap">{t('csTypeForTicked')}</span>
            <select className="input" style={{ width: 220, height: 30 }} value={forAll} onChange={(e) => applyAll(e.target.value)}>
              <option value="">—</option>
              {typeList.map((c) => <option key={c.id} value={String(c.id)}>{name(c)}</option>)}
              <option value="none">{t('dmNoType')}</option>
            </select>
          </span>
        )}
        {tab !== 'loose' && <span className="muted small">{tab === 'deleted' ? t('dlHint') : t('csHintAll')}</span>}
        <span className="grow" />
        <Button icon="refresh" disabled={check.isFetching} onClick={() => void check.refetch()}>{t('csCheckAgain')}</Button>
        <Button onClick={onClose}>{t('close')}</Button>
        {tab === 'loose' && (
          <Button variant="primary" icon="plus" busy={busy} disabled={looseChosen.length === 0} onClick={() => void add()}>{t('csAddToList')}{looseChosen.length ? ` (${number(looseChosen.length)})` : ''}</Button>
        )}
        {tab === 'deleted' && canDelete && (<>
          <Button icon="trash" disabled={!deletedIds.length || del.busy} onClick={() => setPurging(deletedIds)}>{t('dlPurge')}{deletedIds.length ? ` (${number(deletedIds.length)})` : ''}</Button>
          <Button variant="primary" icon="undo" busy={del.busy} disabled={!deletedIds.length} onClick={() => void restore()}>{t('dlRestore')}{deletedIds.length ? ` (${number(deletedIds.length)})` : ''}</Button>
        </>)}
      </>}>
      {check.isLoading || (check.isFetching && !check.data) ? <div className="col" style={{ alignItems: 'center', gap: 10, paddingTop: 80 }}><Spinner /><span className="muted">{t('csChecking')}</span></div>
        : error ? <Empty>{error}</Empty> : (
          <div className="col" style={{ height: '100%', minHeight: 0, gap: 12 }}>
            <div className="im-stats" role="tablist">
              <SumTile icon="folder" tone="c-amber" label={t('csInFolder')} value={number(count('all'))} on={tab === 'all'} onClick={() => pick('all')} />
              <SumTile icon="check" tone="c-green" label={t('csInList')} value={number(count('listed'))} on={tab === 'listed'} onClick={() => pick('listed')} />
              <SumTile icon="trash" tone="c-red" label={t('csDeleted')} value={number(count('deleted'))} on={tab === 'deleted'} onClick={() => pick('deleted')} hint={count('deleted') ? t('csDeletedHint') : undefined} />
              <SumTile icon="plus" tone="c-blue" label={t('csNotListed')} value={number(count('loose'))} on={tab === 'loose'} onClick={() => pick('loose')} hint={count('loose') ? t('csLooseHint') : undefined} />
            </div>
            {shown.length === 0 ? <Empty>{emptyText}</Empty> : (
              <div className="im-table">
                <div className="fm-scroll" style={{ padding: 0 }}>
                  <table className="table fm-table" style={{ width: '100%' }}>
                    <thead><tr>
                      <th style={{ width: 30 }}>{tickable.length > 0 && <input type="checkbox" checked={allOn} onChange={() => setTicked(allOn ? new Set() : new Set(tickable.map((i) => i.key)))} />}</th>
                      <th>{t('csName')}</th><th style={{ width: 150 }}>{t('csStatus')}</th><th style={{ width: 230 }}>{t('dmDocType')}</th><th style={{ width: 110 }}>{t('dmDate')}</th><th style={{ width: 90 }}>{t('dmSize')}</th>
                    </tr></thead>
                    <tbody>
                      {shown.map((i) => {
                        const pdf = /\.pdf$/i.test(i.name);
                        const can = i.status === 'loose' || i.status === 'deleted';
                        const on = ticked.has(i.key);
                        return (
                          <tr key={i.key} className={on ? 'checked' : ''} onClick={can ? () => toggle(i.key) : undefined} style={can ? { cursor: 'pointer' } : undefined}>
                            <td>{can && <input type="checkbox" readOnly checked={on} />}</td>
                            <td><span className="row" style={{ gap: 6 }} title={i.key}><Icon name={pdf ? 'pdf' : 'image'} size={15} className={pdf ? 'c-red' : 'c-blue'} /><span className="ellipsis">{i.title && i.status !== 'loose' ? i.title : i.name}</span>{i.title && i.status !== 'loose' && i.title !== i.name && <span className="muted small ellipsis ltr">{i.name}</span>}</span></td>
                            <td><StatusChip status={i.status} /></td>
                            <td onClick={(e) => i.status === 'loose' && e.stopPropagation()}>
                              {i.status === 'loose' ? (
                                <select className={`input cs-type ${typeOf(i) ? '' : 'muted'}`} value={typeOf(i)} onChange={(e) => setTypes((cur) => ({ ...cur, [i.key]: e.target.value }))}>
                                  <option value="">{t('dmNoType')}</option>
                                  {typeList.map((c) => <option key={c.id} value={String(c.id)}>{name(c)}</option>)}
                                </select>
                              ) : typeName(i.category_id) || <span className="muted">{t('dmNoType')}</span>}
                            </td>
                            <td className="ltr nowrap">{i.modified.slice(0, 10)}</td>
                            <td className="ltr muted nowrap">{sizeText(i.size)}</td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </div>
            )}
          </div>
        )}
      {purging && <PurgeConfirm count={purging.length} onYes={() => void purge(purging)} onClose={() => setPurging(null)} />}
    </Dialog>
  );
}

function is(status: FolderStatus, tab: Tab): boolean {
  return tab === 'all' || status === tab || (tab === 'listed' && status === 'original');
}

function StatusChip({ status }: { status: FolderStatus }) {
  const { t } = useI18n();
  if (status === 'listed') return <Chip tone="ok">{t('csInList')}</Chip>;
  if (status === 'original') return <Chip tone="mute" title={t('csOriginalHint')}>{t('csOriginal')}</Chip>;
  if (status === 'deleted') return <Chip tone="bad">{t('csDeleted')}</Chip>;
  return <Chip tone="info">{t('csNotListed')}</Chip>;
}

function SumTile({ icon, tone, label, value, on, onClick, hint }: { icon: IconName; tone: string; label: string; value: string; on: boolean; onClick: () => void; hint?: string }) {
  return (
    <button type="button" role="tab" aria-selected={on} className={`cs-tile ${on ? 'on' : ''}`} onClick={onClick}>
      <Icon name={icon} size={18} className={tone} />
      <span className="col" style={{ gap: 0, alignItems: 'flex-start', minWidth: 0 }}>
        <span className="muted small">{label}</span>
        <b style={{ fontSize: 20 }}>{value}</b>
        {hint && <span className="small c-blue ellipsis" style={{ maxWidth: '100%' }}>{hint}</span>}
      </span>
    </button>
  );
}
