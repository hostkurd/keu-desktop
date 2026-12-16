import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { ApiError, api, type Single } from '../../lib/api';
import { useI18n } from '../../lib/i18n';
import { useLookups } from '../../lib/lookups';
import { Button, Chip, Empty, Spinner } from '../../ui/controls';
import { DataTable, type Column } from '../../ui/DataTable';
import { Icon } from '../../ui/Icon';
import { Dialog, useToast } from '../../ui/popups';
import { ownerFolder, sizeText, useRefreshDocs, type OwnerRef } from './docs';

/**
 * Files that sit in the owner's S3 folder but were never saved as documents
 * (the old app sometimes uploaded without a database row). The server lists
 * the folder; Add saves the chosen files as documents, leaving them in place.
 */

type Loose = { key: string; name: string; size: number; modified: string; category_id: number | null };
type Found = { prefix: string; files: Loose[] };

export function CheckS3Dialog({ owner, onClose }: { owner: OwnerRef; onClose: () => void }) {
  const { t, number, name } = useI18n();
  const lookups = useLookups();
  const toast = useToast();
  const refresh = useRefreshDocs();
  const [off, setOff] = useState<Set<string>>(new Set());
  const [busy, setBusy] = useState(false);
  const body = { [`${owner.owner}_id`]: owner.id };
  const found = useQuery({
    queryKey: ['documents-s3', owner.owner, owner.id],
    queryFn: () => api.post<Single<Found>>('/documents/scan', { ...body, dry_run: true }).then((r) => r.data),
    gcTime: 0,
  });
  const files = found.data?.files ?? [];
  const chosen = files.filter((f) => !off.has(f.key));
  const typeName = (id: number | null) => (id ? name(lookups.list('document-categories').find((c) => c.id === id) ?? { name_ku: '', name_en: '' }) : '');

  const add = async () => {
    setBusy(true);
    try {
      const r = await api.post<Single<{ added: number }>>('/documents/scan', { ...body, keys: chosen.map((f) => f.key) });
      await refresh(owner);
      toast(`${number(r.data.added)} ${t('csAdded')}`);
      onClose();
    } catch (err) {
      toast(err instanceof ApiError ? err.message : t('error'), 'bad');
    } finally {
      setBusy(false);
    }
  };

  const columns: Column<Loose>[] = [
    { key: 'on', label: '', width: '5%', render: (f) => <input type="checkbox" checked={!off.has(f.key)} onChange={() => setOff((s) => { const n = new Set(s); if (n.has(f.key)) n.delete(f.key); else n.add(f.key); return n; })} /> },
    { key: 'name', label: t('csName'), width: '40%', render: (f) => <span className="row" style={{ gap: 6 }}><Icon name={/\.pdf$/i.test(f.name) ? 'pdf' : 'image'} size={15} className={/\.pdf$/i.test(f.name) ? 'c-red' : 'c-blue'} /><span className="ellipsis">{f.name}</span></span> },
    { key: 'type', label: t('dmDocType'), width: '25%', render: (f) => (f.category_id ? <Chip tone="info">{typeName(f.category_id)}</Chip> : <Chip tone="mute">{t('dmNoType')}</Chip>) },
    { key: 'date', label: t('dmDate'), width: '15%', ltr: true, render: (f) => f.modified.slice(0, 10) },
    { key: 'size', label: t('dmSize'), width: '15%', ltr: true, render: (f) => sizeText(f.size) },
  ];

  return (
    <Dialog className="im-dialog" icon="search" iconTone="blue" title={t("csTitle")} subtitle={<span className="ltr small">S3 · {ownerFolder(owner)}</span>} width={860} height={600} onClose={onClose}
      footer={<>
        <span className="muted small">{t('csHint')}</span>
        <span className="grow" />
        <Button onClick={onClose}>{t('close')}</Button>
        {files.length > 0 && <Button variant="primary" icon="plus" busy={busy} disabled={chosen.length === 0} onClick={() => void add()}>{t('csAdd')} ({number(chosen.length)})</Button>}
      </>}>
      {found.isLoading ? <div className="col" style={{ alignItems: 'center', gap: 10, paddingTop: 80 }}><Spinner /><span className="muted">{t('csChecking')}</span></div>
        : found.error ? <Empty>{found.error.message.includes('s3:ListBucket') ? t('csNoList') : found.error.message}</Empty>
        : files.length === 0 ? <Empty>{t('csNone')}</Empty> : (
          <div className="col" style={{ height: '100%', minHeight: 0, gap: 10 }}>
            <div className="im-note"><Icon name="info" size={15} className="c-blue" /><span><b>{number(files.length)}</b> {t('csFound')}</span></div>
            <div className="im-table"><DataTable columns={columns} rows={files} rowKey={(f) => f.key} label={t('csTitle')} /></div>
          </div>
        )}
    </Dialog>
  );
}
