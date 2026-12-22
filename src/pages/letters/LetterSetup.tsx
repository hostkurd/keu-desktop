import { useEffect, useRef, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { api, type Single } from '../../lib/api';
import { useI18n } from '../../lib/i18n';
import { Button, Checkbox, Chip, TextField } from '../../ui/controls';
import { DataTable, type Column } from '../../ui/DataTable';
import { Dialog, useToast } from '../../ui/popups';
import { errorOf, useNumbering, useRecipients, type Recipient } from './letters';
import { useLetterText } from './text';
import { Card, Prop, ReadOnlyBar } from './Offices';
import { useSaver } from '../settingsSave';
import { useSettingsDialog } from '../SettingsDialog';
import { useAuth } from '../../lib/auth';
import { useDocs } from '../../shell/docs';

export type SetupSection = 'templates' | 'recipients' | 'signers' | 'numbering';

/**
 * The letter setup lives in Settings › Letters (0.6.0: one place); templates
 * have their own tab (Khalat 2026-12-18). Signers are the office managers,
 * in Settings › General settings.
 */
export const useLetterSetup = () => {
  const open = useSettingsDialog();
  const docs = useDocs();
  return (s: SetupSection) => (s === 'templates' ? docs.open('/letters/templates') : open(s === 'recipients' ? 'lt-recipients' : s === 'numbering' ? 'lt-numbering' : 'keu-head'));
};

/* ---- Recipients --------------------------------------------------------- */

type RecipientForm = { id: number; name: string; name_en: string; address: string; active: boolean };

export function RecipientsPage() {
  const l = useLetterText();
  const { number } = useI18n();
  const rows = useRecipients().data ?? [];
  const mayEdit = useAuth().can('letters.templates');
  const [sel, setSel] = useState<number | null>(null);
  const [edit, setEdit] = useState<RecipientForm | null>(null);
  const open = (r: Recipient | null) => setEdit(r ? { id: r.id, name: r.name, name_en: r.name_en ?? '', address: r.address ?? '', active: r.active } : { id: 0, name: '', name_en: '', address: '', active: true });
  const columns: Column<Recipient>[] = [
    { key: 'name', label: l('ltRecipient'), width: '36%', render: (r) => <b>{r.name}</b> },
    { key: 'en', label: 'English', width: '28%', ltr: true, render: (r) => r.name_en ?? '' },
    { key: 'address', label: l('ltAddress'), width: '20%', render: (r) => r.address ?? '' },
    { key: 'used', label: l('ltLettersSent'), width: '10%', ltr: true, render: (r) => number(r.used) },
    { key: 'active', label: '', width: '6%', render: (r) => (r.active ? <Chip tone="ok">{l('ltActive')}</Chip> : <Chip tone="mute">{l('ltOff')}</Chip>) },
  ];
  const chosen = rows.find((r) => r.id === sel) ?? null;
  return (
    <div className="col" style={{ gap: 10, minHeight: 0, flex: 1 }}>
      {mayEdit
        ? <div className="row" style={{ gap: 8 }}><Button icon="plus" onClick={() => open(null)}>{l('ltNewRecipient')}</Button><Button icon="edit" disabled={!chosen} onClick={() => open(chosen)}>{l('ltEdit')}</Button></div>
        : <ReadOnlyBar />}
      <DataTable label={l('ltRecipients')} columns={columns} rows={rows} rowKey={(r) => r.id} selected={sel} onSelect={(r) => setSel(r.id)} onOpen={(r) => mayEdit && open(r)} />
      {edit && <RecipientDialog value={edit} onClose={() => setEdit(null)} onSaved={(id) => { setSel(id); setEdit(null); }} />}
    </div>
  );
}

function RecipientDialog({ value, onClose, onSaved }: { value: RecipientForm; onClose: () => void; onSaved: (id: number) => void }) {
  const l = useLetterText();
  const { t } = useI18n();
  const toast = useToast();
  const queryClient = useQueryClient();
  const [f, setF] = useState(value);
  const [busy, setBusy] = useState(false);
  const save = async () => {
    setBusy(true);
    try {
      const payload = { name: f.name, name_en: f.name_en || null, address: f.address || null, active: f.active };
      const id = f.id ? (await api.put(`/letter-recipients/${f.id}`, payload), f.id) : (await api.post<Single<{ id: number }>>('/letter-recipients', payload)).data.id;
      await queryClient.invalidateQueries({ queryKey: ['letter-recipients'] });
      toast(l('ltSaved'));
      onSaved(id);
    } catch (e) { toast(errorOf(e, t('error')), 'bad'); } finally { setBusy(false); }
  };
  return (
    <Dialog icon="building" title={f.id ? l('ltEditRecipient') : l('ltNewRecipient')} width={520} closeOnOverlay={false} onClose={onClose}
      footer={<><span className="grow" /><Button onClick={onClose}>{t('cancel')}</Button><Button variant="primary" icon="save" busy={busy} disabled={!f.name.trim()} onClick={() => void save()}>{t('save')}</Button></>}>
      <div className="col" style={{ gap: 10 }}>
        <TextField label={l('ltRecipient')} value={f.name} onValue={(v) => setF({ ...f, name: v })} />
        <TextField label="English" ltr value={f.name_en} onValue={(v) => setF({ ...f, name_en: v })} />
        <TextField label={l('ltAddress')} value={f.address} onValue={(v) => setF({ ...f, address: v })} />
        <Checkbox label={l('ltActive')} checked={f.active} onValue={(v) => setF({ ...f, active: v })} />
      </div>
    </Dialog>
  );
}

/* ---- Signers ------------------------------------------------------------ */


const MAX_IMAGE = 400_000;

/** A picked image made small enough for the server (at most 900x450, PNG keeps a clear background). */
export async function imageData(file: File): Promise<string | null> {
  const url = URL.createObjectURL(file);
  try {
    const img = new Image();
    img.src = url;
    await img.decode();
    for (const max of [900, 700, 500, 360]) {
      const k = Math.min(1, max / img.naturalWidth, (max / 2) / img.naturalHeight * 2);
      const canvas = document.createElement('canvas');
      canvas.width = Math.max(1, Math.round(img.naturalWidth * k));
      canvas.height = Math.max(1, Math.round(img.naturalHeight * k));
      canvas.getContext('2d')!.drawImage(img, 0, 0, canvas.width, canvas.height);
      const png = canvas.toDataURL('image/png');
      if (png.length <= MAX_IMAGE) return png;
      const webp = canvas.toDataURL('image/webp', 0.9);
      if (webp.startsWith('data:image/webp') && webp.length <= MAX_IMAGE) return webp;
    }
    return null;
  } finally {
    URL.revokeObjectURL(url);
  }
}

export function ImagePick({ label, value, onValue }: { label: string; value: string | null; onValue: (v: string | null) => void }) {
  const l = useLetterText();
  const toast = useToast();
  const input = useRef<HTMLInputElement>(null);
  const pick = async (file: File | undefined) => {
    if (!file) return;
    const data = await imageData(file).catch(() => null);
    if (data) onValue(data); else toast(l('ltImageTooBig'), 'bad');
  };
  return (
    <div className="field">
      <label>{label}</label>
      <div className="lt-signer-imgs" style={{ gridTemplateColumns: '1fr' }}><div>{value ? <img src={value} alt="" /> : <i />}</div></div>
      <div className="row" style={{ gap: 6, marginTop: 6 }}>
        <Button size="sm" icon="image" onClick={() => input.current?.click()}>{l('ltChooseImage')}</Button>
        {value && <Button size="sm" icon="trash" onClick={() => onValue(null)}>{l('ltRemoveImage')}</Button>}
      </div>
      <input ref={input} type="file" accept="image/png,image/jpeg,image/webp" hidden onChange={(e) => { void pick(e.target.files?.[0]); e.target.value = ''; }} />
    </div>
  );
}

/* ---- Numbering ---------------------------------------------------------- */

export function NumberingPage() {
  const l = useLetterText();
  const queryClient = useQueryClient();
  const n = useNumbering().data;
  const [prefix, setPrefix] = useState('');
  const [startAt, setStartAt] = useState('1');
  const [restart, setRestart] = useState(true);
  const [approval, setApproval] = useState(true);
  const [block, setBlock] = useState(false);
  useEffect(() => { if (n) { setPrefix(n.prefix); setStartAt(String(n.start_at)); setRestart(n.restart_yearly); setApproval(n.require_approval); setBlock(n.block_fees); } }, [n]);
  const example = `${prefix}${new Date().getFullYear()}/${String(Number(startAt) || 1).padStart(4, '0')}`;
  const dirty = !!n && (prefix !== n.prefix || Number(startAt) !== n.start_at || restart !== n.restart_yearly || approval !== n.require_approval || block !== n.block_fees);
  const mayEdit = useAuth().can('letters.templates');
  const reset = () => { if (n) { setPrefix(n.prefix); setStartAt(String(n.start_at)); setRestart(n.restart_yearly); setApproval(n.require_approval); setBlock(n.block_fees); } };
  useSaver(!mayEdit ? null : {
    dirty,
    undo: reset,
    save: async () => {
      await api.put('/letter-settings', { prefix, start_at: Math.max(1, Number(startAt) || 1), restart_yearly: restart, require_approval: approval, block_fees: block });
      await queryClient.invalidateQueries({ queryKey: ['letter-numbering'] });
    },
  });
  return (
    <div className="ls-form ls-wide">
      {!mayEdit && <ReadOnlyBar />}
      <Card fold="numbering" icon="tag" title={l('ltNumbering')} hint={l('ltNumberingHint')}>
        <div className="lt-numbox">
          <span className="muted small">{l('ltExample')}</span>
          <b className="ltr">{example}</b>
          <span className="muted small">{l('ltLastIssued')}: <span className="ltr">{n?.last_issued ?? '—'}</span> · {l('ltNumberNext')}: <b className="ltr">{n?.next}</b></span>
        </div>
        <Prop label={l('ltPrefix')}><TextField ltr value={prefix} onValue={(v) => setPrefix(v.replace(/[^A-Za-z0-9/-]/g, '').slice(0, 12))} placeholder="KEU-" disabled={!mayEdit} fieldClass="ls-short" /></Prop>
        <Prop label={l('ltStartAt')}><TextField ltr value={startAt} onValue={(v) => setStartAt(v.replace(/\D/g, ''))} hint={l('ltStartAtHint')} disabled={!mayEdit} fieldClass="ls-short" /></Prop>
        <div className="ls-checks"><Checkbox label={l('ltRestartYearly')} checked={restart} onValue={setRestart} disabled={!mayEdit} /></div>
      </Card>
      <Card fold="rules" icon="shield" title={l('ltRules')}>
        <div className="ls-checks">
          <Checkbox label={l('ltRequireApproval')} checked={approval} onValue={setApproval} disabled={!mayEdit} />
          <div className="col" style={{ gap: 2 }}>
            <Checkbox label={l('ltBlockFees')} checked={block} onValue={setBlock} disabled={!mayEdit} />
            <span className="muted small" style={{ paddingInlineStart: 26 }}>{l('ltBlockFeesHint')}</span>
          </div>
        </div>
      </Card>
    </div>
  );
}
