import { useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { ApiError, api, type Single } from '../../lib/api';
import { useI18n } from '../../lib/i18n';
import { useLookups } from '../../lib/lookups';
import { Button, Empty, Spinner } from '../../ui/controls';
import { Icon } from '../../ui/Icon';
import { Dialog, useToast } from '../../ui/popups';
import { looseKey, useFolderCheck } from './DocTools';
import { docsKey, ownerFolder, sizeText, type OwnerRef } from './docs';

/**
 * Files that sit in the owner's S3 folder but were never saved as documents
 * (the old app sometimes uploaded without a database row). Each gets the
 * type its name suggests, which can be changed here one by one or for all
 * ticked files; Add saves them as documents and leaves the files in place.
 */
export function CheckS3Dialog({ owner, onClose }: { owner: OwnerRef; onClose: () => void }) {
  const { t, number, name } = useI18n();
  const lookups = useLookups();
  const toast = useToast();
  const queryClient = useQueryClient();
  const check = useFolderCheck(owner, true);
  const files = check.data?.files ?? [];
  const summary = check.data?.summary;
  const [off, setOff] = useState<Set<string>>(new Set());
  const [types, setTypes] = useState<Record<string, string>>({});
  const [forAll, setForAll] = useState('');
  const [busy, setBusy] = useState(false);
  const typeList = lookups.list('document-categories').filter((c) => c.is_active !== false && (!c.applies_to || c.applies_to === owner.owner));
  const typeOf = (key: string, guess: number | null) => types[key] ?? (guess ? String(guess) : '');
  const chosen = files.filter((f) => !off.has(f.key));
  const allOn = chosen.length === files.length;

  const applyAll = (v: string) => {
    setForAll(v);
    if (v === '') return;
    setTypes((cur) => ({ ...cur, ...Object.fromEntries(chosen.map((f) => [f.key, v === 'none' ? '' : v])) }));
  };

  const add = async () => {
    setBusy(true);
    try {
      const r = await api.post<Single<{ added: number }>>('/documents/scan', {
        [`${owner.owner}_id`]: owner.id,
        files: chosen.map((f) => ({ key: f.key, category_id: typeOf(f.key, f.category_id) ? Number(typeOf(f.key, f.category_id)) : null })),
      });
      await Promise.all([queryClient.invalidateQueries({ queryKey: docsKey(owner) }), queryClient.invalidateQueries({ queryKey: looseKey(owner) })]);
      toast(`${number(r.data.added)} ${t('csAdded')}`);
      onClose();
    } catch (err) {
      toast(err instanceof ApiError ? err.message : t('error'), 'bad');
    } finally {
      setBusy(false);
    }
  };

  const error = check.error ? (check.error.message.includes('s3:ListBucket') ? t('csNoList') : check.error.message) : null;

  return (
    <Dialog className="im-dialog" icon="folder" iconTone="blue" title={t('csTitle')} subtitle={<span className="ltr small">S3 · {ownerFolder(owner)}</span>} width={980} height={640} onClose={onClose}
      footer={<>
        <span className="muted small">{t('csHint')}</span>
        <span className="grow" />
        <Button icon="refresh" disabled={check.isFetching} onClick={() => void check.refetch()}>{t('csCheckAgain')}</Button>
        <Button onClick={onClose}>{t('close')}</Button>
        {files.length > 0 && <Button variant="primary" icon="plus" busy={busy} disabled={chosen.length === 0} onClick={() => void add()}>{t('csAdd')} ({number(chosen.length)})</Button>}
      </>}>
      {check.isLoading || (check.isFetching && !check.data) ? <div className="col" style={{ alignItems: 'center', gap: 10, paddingTop: 80 }}><Spinner /><span className="muted">{t('csChecking')}</span></div>
        : error ? <Empty>{error}</Empty> : (
          <div className="col" style={{ height: '100%', minHeight: 0, gap: 12 }}>
            {summary && (
              <div className="im-stats">
                <SumTile icon="folder" tone="c-amber" label={t('csInFolder')} value={number(summary.total)} />
                <SumTile icon="check" tone="c-green" label={t('csInList')} value={number(summary.listed)} />
                <SumTile icon="trash" tone="c-red" label={t('csDeleted')} value={number(summary.deleted)} />
                <SumTile icon="plus" tone="c-blue" label={t('csNotListed')} value={number(files.length)} strong />
              </div>
            )}
            {files.length === 0 ? <Empty>{t('csNone')}</Empty> : (<>
              <div className="row" style={{ gap: 10 }}>
                <span className="muted small">{t('csTypeForTicked')}</span>
                <select className="input" style={{ width: 240 }} value={forAll} onChange={(e) => applyAll(e.target.value)}>
                  <option value="">—</option>
                  {typeList.map((c) => <option key={c.id} value={String(c.id)}>{name(c)}</option>)}
                  <option value="none">{t('dmNoType')}</option>
                </select>
                <span className="grow" />
                <span className="muted small">{number(chosen.length)} / {number(files.length)}</span>
              </div>
              <div className="im-table">
                <div className="fm-scroll" style={{ padding: 0 }}>
                  <table className="table fm-table" style={{ width: '100%' }}>
                    <thead><tr>
                      <th style={{ width: 30 }}><input type="checkbox" checked={allOn} onChange={() => setOff(allOn ? new Set(files.map((f) => f.key)) : new Set())} /></th>
                      <th>{t('csName')}</th><th style={{ width: 230 }}>{t('dmDocType')}</th><th style={{ width: 110 }}>{t('dmDate')}</th><th style={{ width: 90 }}>{t('dmSize')}</th>
                    </tr></thead>
                    <tbody>
                      {files.map((f) => {
                        const pdf = /\.pdf$/i.test(f.name);
                        const on = !off.has(f.key);
                        return (
                          <tr key={f.key} className={on ? '' : 'dim'}>
                            <td><input type="checkbox" checked={on} onChange={() => setOff((s) => { const n = new Set(s); if (n.has(f.key)) n.delete(f.key); else n.add(f.key); return n; })} /></td>
                            <td><span className="row" style={{ gap: 6 }}><Icon name={pdf ? 'pdf' : 'image'} size={15} className={pdf ? 'c-red' : 'c-blue'} /><span className="ellipsis">{f.name}</span></span></td>
                            <td>
                              <select className={`input cs-type ${typeOf(f.key, f.category_id) ? '' : 'muted'}`} value={typeOf(f.key, f.category_id)} onChange={(e) => setTypes((cur) => ({ ...cur, [f.key]: e.target.value }))}>
                                <option value="">{t('dmNoType')}</option>
                                {typeList.map((c) => <option key={c.id} value={String(c.id)}>{name(c)}</option>)}
                              </select>
                            </td>
                            <td className="ltr nowrap">{f.modified.slice(0, 10)}</td>
                            <td className="ltr muted nowrap">{sizeText(f.size)}</td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </div>
            </>)}
          </div>
        )}
    </Dialog>
  );
}

function SumTile({ icon, tone, label, value, strong }: { icon: 'folder' | 'check' | 'trash' | 'plus'; tone: string; label: string; value: string; strong?: boolean }) {
  return (
    <div className={`cs-tile ${strong ? 'strong' : ''}`}>
      <Icon name={icon} size={18} className={tone} />
      <span className="col" style={{ gap: 0 }}><span className="muted small">{label}</span><b style={{ fontSize: 20 }}>{value}</b></span>
    </div>
  );
}
