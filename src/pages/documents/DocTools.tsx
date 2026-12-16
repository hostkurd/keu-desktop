import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { ApiError, api, type Page, type Single } from '../../lib/api';
import { useI18n } from '../../lib/i18n';
import type { DocumentRow } from '../../lib/types';
import { Button, Chip, Empty, Spinner } from '../../ui/controls';
import { Icon } from '../../ui/Icon';
import { Dialog, Menu, MessageBox, useMenu, useToast } from '../../ui/popups';
import { TypePicker } from './Capture';
import { docIcon, docsKey, sizeText, useRefreshDocs, type Owner, type OwnerRef } from './docs';

/**
 * Tools around the file manager: the check of the owner's S3 folder (files
 * there that are not in the list), setting the type of many documents and
 * the Deleted list (restore, delete for good).
 */

export type Loose = { key: string; name: string; size: number; modified: string; category_id: number | null };
/** loose = not in the list; original = the kept original of an edited document. */
export type FolderStatus = 'listed' | 'original' | 'deleted' | 'loose';
export type FolderItem = Loose & { status: FolderStatus; document_id: number | null; title: string | null };
export type FolderCheck = { prefix: string; files: Loose[]; items?: FolderItem[]; summary: { total: number; listed: number; deleted: number } };

export const looseKey = (o: { owner: Owner; id: number }) => [o.owner, o.id, 'documents-s3'];

/** The owner's S3 folder checked once when the window opens (bureaus and engineers only). */
export function useFolderCheck(owner: OwnerRef, enabled: boolean) {
  return useQuery({
    queryKey: looseKey(owner),
    queryFn: () => api.post<Single<FolderCheck>>('/documents/scan', { [`${owner.owner}_id`]: owner.id, dry_run: true }).then((r) => r.data),
    enabled: enabled && owner.owner !== 'project',
    staleTime: 5 * 60_000,
    retry: false,
  });
}

/** "3 files in the S3 folder are not in the list": shown above the files when there are any. */
export function FolderBar({ check, onShow }: { check: ReturnType<typeof useFolderCheck>; onShow: () => void }) {
  const { t, number } = useI18n();
  const [hidden, setHidden] = useState(false);
  const n = check.data?.files.length ?? 0;
  if (hidden || n === 0) return null;
  return (
    <div className="fm-notice">
      <Icon name="info" size={16} className="c-blue" />
      <span className="grow"><b>{number(n)}</b> {t('fbNotListed')}</span>
      <Button size="sm" variant="primary" icon="plus" onClick={onShow}>{t('fbReview')}</Button>
      <button type="button" className="iconbtn" title={t('close')} onClick={() => setHidden(true)}><Icon name="x" size={14} /></button>
    </div>
  );
}

/** Type for several documents at once. */
export function SetTypeDialog({ owner, docs, onClose }: { owner: OwnerRef; docs: DocumentRow[]; onClose: () => void }) {
  const { t, number } = useI18n();
  const toast = useToast();
  const refresh = useRefreshDocs();
  const [type, setType] = useState(docs.every((d) => d.category_id === docs[0].category_id) && docs[0].category_id ? String(docs[0].category_id) : '');
  const [busy, setBusy] = useState(false);
  const save = async () => {
    setBusy(true);
    try {
      const r = await api.put<Single<{ updated: number }>>('/documents/type', { ids: docs.map((d) => d.id), category_id: type ? Number(type) : null });
      await refresh(owner);
      toast(`${number(r.data.updated)} ${t('stDone')}`);
      onClose();
    } catch (err) {
      toast(err instanceof ApiError ? err.message : t('error'), 'bad');
    } finally {
      setBusy(false);
    }
  };
  return (
    <Dialog icon="tag" title={t('stTitle')} subtitle={`${number(docs.length)} ${t('filesWord')}`} width={460} closeOnOverlay={false} onClose={onClose}
      footer={<><span className="grow" /><Button onClick={onClose}>{t('cancel')}</Button><Button variant="primary" icon="check" busy={busy} onClick={() => void save()}>{t('save')}</Button></>}>
      <div className="col" style={{ gap: 10 }}>
        <TypePicker owner={owner.owner} value={type} onValue={setType} />
        <span className="muted small">{t('stHint')}</span>
      </div>
    </Dialog>
  );
}

/* ---- Deleted documents -------------------------------------------------- */

export const deletedKey = (o: { owner: Owner; id: number }) => [o.owner, o.id, 'documents-deleted'];

export function useDeletedDocs(o: { owner: Owner; id: number }, enabled: boolean) {
  return useQuery({
    queryKey: deletedKey(o),
    queryFn: () => api.get<Page<DocumentRow & { deleted_at: string }>>('/documents', { [`${o.owner}_id`]: o.id, deleted: 1, per_page: 5000 }).then((r) => r.data),
    enabled,
    staleTime: 60_000,
  });
}

/** Restore, or delete for good (the S3 files too), one by one; refreshes every list after. */
export function useDeletedActions(owner: OwnerRef) {
  const { t, number } = useI18n();
  const toast = useToast();
  const queryClient = useQueryClient();
  const [busy, setBusy] = useState(false);
  const each = async (ids: number[], call: (id: number) => Promise<unknown>, done: string) => {
    setBusy(true);
    let ok = 0;
    try {
      for (const id of ids) { await call(id); ok++; }
      toast(`${number(ok)} ${done}`);
    } catch (err) {
      if (ok) toast(`${number(ok)} ${done}`);
      toast(err instanceof ApiError ? err.message : t('error'), 'bad');
    } finally {
      setBusy(false);
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: deletedKey(owner) }),
        queryClient.invalidateQueries({ queryKey: docsKey(owner) }),
        queryClient.invalidateQueries({ queryKey: looseKey(owner) }),
      ]);
    }
  };
  return {
    busy,
    restore: (ids: number[]) => each(ids, (id) => api.post(`/documents/${id}/undelete`, {}), t('dlRestored')),
    purge: (ids: number[]) => each(ids, (id) => api.delete(`/documents/${id}/purge`), t('dlPurged')),
  };
}

/** "Delete for good?" — the files leave S3 too and cannot come back. */
export function PurgeConfirm({ count, onYes, onClose }: { count: number; onYes: () => void; onClose: () => void }) {
  const { t, number } = useI18n();
  return (
    <MessageBox kind="warning" title={t('dlPurge')} heading={count === 1 ? t('dlPurgeOne') : `${t('dlPurgeMany')} (${number(count)})`} onClose={onClose}
      buttons={[
        { label: t('dlPurge'), primary: true, onClick: () => { onClose(); onYes(); } },
        { label: t('cancel'), focus: true, onClick: onClose },
      ]}>{t('dlPurgeHint')}</MessageBox>
  );
}

/** The Deleted list: restore, or delete for good (the S3 file too). */
export function DeletedView({ owner, typeName }: { owner: OwnerRef; typeName: (d: DocumentRow) => string }) {
  const { t, number } = useI18n();
  const menu = useMenu();
  const data = useDeletedDocs(owner, true);
  const rows = data.data ?? [];
  const [checked, setChecked] = useState<number[]>([]);
  const [purging, setPurging] = useState<DocumentRow[] | null>(null);
  const act = useDeletedActions(owner);
  const busy = act.busy;
  const chosen = rows.filter((d) => checked.includes(d.id));
  const restore = (docs: DocumentRow[]) => { setChecked([]); return act.restore(docs.map((d) => d.id)); };
  const purge = (docs: DocumentRow[]) => { setChecked([]); return act.purge(docs.map((d) => d.id)); };
  const toggle = (id: number) => setChecked((c) => (c.includes(id) ? c.filter((x) => x !== id) : [...c, id]));

  if (data.isLoading) return <Spinner />;
  if (data.error) return <Empty>{data.error.message}</Empty>;
  return (
    <div className="col" style={{ height: '100%', minHeight: 0, gap: 10 }}>
      <div className="fm-notice warn">
        <Icon name="trash" size={16} className="c-red" />
        <span className="grow">{t('dlHint')}</span>
        <Button size="sm" icon="undo" disabled={!chosen.length || busy} onClick={() => void restore(chosen)}>{t('dlRestore')}{chosen.length ? ` (${number(chosen.length)})` : ''}</Button>
        <Button size="sm" icon="trash" disabled={!chosen.length || busy} onClick={() => setPurging(chosen)}>{t('dlPurge')}{chosen.length ? ` (${number(chosen.length)})` : ''}</Button>
      </div>
      {rows.length === 0 ? <Empty>{t('dlNone')}</Empty> : (
        <div className="fm-scroll" style={{ padding: 0 }}>
          <table className="table fm-table" style={{ width: '100%' }}>
            <thead><tr>
              <th style={{ width: 30 }}><input type="checkbox" checked={checked.length === rows.length} onChange={(e) => setChecked(e.target.checked ? rows.map((d) => d.id) : [])} /></th>
              <th style={{ width: 30 }} /><th>{t('dmTitle')}</th><th>{t('dmDocType')}</th><th>{t('dmDate')}</th><th>{t('dlDeletedAt')}</th><th>{t('dmSize')}</th>
            </tr></thead>
            <tbody>
              {rows.map((d) => {
                const ic = docIcon(d);
                return (
                  <tr key={d.id} className={checked.includes(d.id) ? 'checked' : ''} onClick={() => toggle(d.id)}
                    onContextMenu={(e) => { e.preventDefault(); const docs = checked.includes(d.id) && chosen.length > 1 ? chosen : [d]; menu.open({ x: e.clientX, y: e.clientY, head: docs.length > 1 ? `${docs.length} ${t('dmSelected')}` : d.title || d.original_name, items: [
                      { label: t('dlRestore'), icon: 'undo', onSelect: () => void restore(docs) },
                      { separator: true },
                      { label: t('dlPurge'), icon: 'trash', danger: true, onSelect: () => setPurging(docs) },
                    ] }); }}>
                    <td><input type="checkbox" readOnly checked={checked.includes(d.id)} /></td>
                    <td><Icon name={ic.icon} className={ic.tone} /></td>
                    <td>{d.title || d.original_name}</td>
                    <td>{typeName(d) || <Chip tone="mute">{t('dmNoType')}</Chip>}</td>
                    <td className="ltr nowrap">{d.created_at.slice(0, 10)}</td>
                    <td className="ltr nowrap">{(d as DocumentRow & { deleted_at: string }).deleted_at?.slice(0, 16)}</td>
                    <td className="ltr muted nowrap">{sizeText(d.size_bytes)}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
      <Menu state={menu.state} onClose={menu.close} />
      {purging && <PurgeConfirm count={purging.length} onYes={() => void purge(purging)} onClose={() => setPurging(null)} />}
    </div>
  );
}
