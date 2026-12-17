import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { api, type Single } from '../../lib/api';
import { useI18n } from '../../lib/i18n';
import { useLookups } from '../../lib/lookups';
import { Button, Checkbox, Chip, Segmented, SelectField, TextField } from '../../ui/controls';
import { DataTable, type Column } from '../../ui/DataTable';
import { Icon, type IconName } from '../../ui/Icon';
import { NavItem } from '../../ui/layout';
import { Dialog, SectionTitle, SideLayout, useHost, useToast } from '../../ui/popups';
import { LetterSheet } from './LetterSheet';
import { RichEditor, insertHtmlAtCursor } from './RichEditor';
import { FIELDS, errorOf, chipsToMarkers, fillTemplate, markersToChips, useNumbering, useRecipients, useSigners, useTemplates, type FieldScope, type LetterTemplate, type Recipient, type Signer } from './letters';
import { useLetterText, type LtKey } from './text';

export type SetupSection = 'templates' | 'recipients' | 'signers' | 'numbering';
const SECTIONS: { key: SetupSection; label: LtKey; hint: LtKey; icon: IconName }[] = [
  { key: 'templates', label: 'ltTemplates', hint: 'ltTemplatesHint', icon: 'doc' },
  { key: 'recipients', label: 'ltRecipients', hint: 'ltRecipientsHint', icon: 'building' },
  { key: 'signers', label: 'ltSigners', hint: 'ltSignersHint', icon: 'stamp' },
  { key: 'numbering', label: 'ltNumbering', hint: 'ltNumberingHint', icon: 'tag' },
];

const Ctx = createContext<(s: SetupSection) => void>(() => {});
export const useLetterSetup = () => useContext(Ctx);

export function LetterSetupProvider({ children }: { children: ReactNode }) {
  const [open, setOpen] = useState<{ s: SetupSection; n: number } | null>(null);
  const show = useCallback((s: SetupSection) => setOpen((o) => ({ s, n: (o?.n ?? 0) + 1 })), []);
  return <Ctx.Provider value={show}>{children}{open && <LetterSetupDialog key={open.n} first={open.s} onClose={() => setOpen(null)} />}</Ctx.Provider>;
}

/** A section that saves with the dialog's Save button registers its save here. */
type Saver = { save: () => Promise<void>; dirty: boolean } | null;
type Register = (s: Saver) => void;

function LetterSetupDialog({ first, onClose }: { first: SetupSection; onClose: () => void }) {
  const l = useLetterText();
  const { t } = useI18n();
  const toast = useToast();
  const [section, setSection] = useState(first);
  const [saver, setSaver] = useState<Saver>(null);
  const [busy, setBusy] = useState(false);
  const register = useCallback<Register>((s) => setSaver(s), []);
  const cur = SECTIONS.find((s) => s.key === section)!;
  const save = async () => {
    if (!saver) return;
    setBusy(true);
    try { await saver.save(); toast(l('ltSaved')); } catch (e) { toast(errorOf(e, t('error')), 'bad'); } finally { setBusy(false); }
  };
  const go = (s: SetupSection) => { setSaver(null); setSection(s); };
  return (
    <Dialog large bare icon="gear" title={l('ltSetup')} onClose={onClose}
      footer={<>{saver?.dirty && <span className="muted small row" style={{ gap: 6 }}><Icon name="info" size={14} />{l('ltUnsaved')}</span>}<span className="grow" /><Button onClick={onClose}>{t('close')}</Button>
        {saver && <Button variant="primary" icon="save" busy={busy} disabled={!saver.dirty} onClick={() => void save()}>{t('save')}</Button>}</>}>
      <SideLayout fill nav={SECTIONS.map((s) => <NavItem key={s.key} icon={s.icon} label={l(s.label)} active={section === s.key} onClick={() => go(s.key)} />)}>
        <SectionTitle icon={cur.icon} title={l(cur.label)} hint={l(cur.hint)} />
        {section === 'templates' && <Templates register={register} />}
        {section === 'recipients' && <Recipients />}
        {section === 'signers' && <Signers />}
        {section === 'numbering' && <Numbering register={register} />}
      </SideLayout>
    </Dialog>
  );
}

/* ---- Templates ----------------------------------------------------------- */

const SAMPLE: Record<string, string> = {
  'engineer.name': 'هێمن ئەبوبەکر حسێن ئەمین', 'engineer.keu': '20420', 'engineer.rank': 'یاریدەدەر', 'engineer.field': 'کیمیایی',
  'engineer.join_date': '2023/03/14', 'engineer.national_id': '199012345678', 'engineer.branch': 'سلێمانی', 'engineer.university': 'زانکۆی سلێمانی', 'engineer.graduation_year': '2022',
  'bureau.name': 'نووسینگەی ئاسۆ بۆ ڕاوێژکاری ئەندازیاری', 'bureau.keu': '412', 'bureau.type': 'ڕاوێژکاری', 'bureau.fields': 'تەلارسازی، شارستانی، کارەبا، میکانیک', 'bureau.owner': 'ئاراس محەمەد', 'bureau.renewed_year': '2026',
  'letter.recipient': 'بەڕێوەبەرایەتی گشتیی شارەوانییەکانی سلێمانی', 'letter.date': '2026/12/16', 'letter.valid_until': '2027/03/16',
};

const BLANK: LetterTemplate = { id: 0, name: '', name_en: null, applies_to: 'engineer', language: 'ku', subject: '', body: '<p></p>', recipient_id: null, valid_days: null, fee: null, active: true, used: 0 };

function Templates({ register }: { register: Register }) {
  const l = useLetterText();
  const { lang, number } = useI18n();
  const { doc } = useHost();
  const queryClient = useQueryClient();
  const list = useTemplates().data ?? [];
  const recipients = useRecipients().data ?? [];
  const signers = useSigners().data ?? [];
  const [sel, setSel] = useState<number | null>(null);
  const tp = sel === 0 ? BLANK : list.find((x) => x.id === sel) ?? list[0] ?? null;
  const [form, setForm] = useState<LetterTemplate | null>(null);
  const [version, setVersion] = useState(0);
  const [body, setBody] = useState('');
  const [start, setStart] = useState('');
  const [showPreview, setShowPreview] = useState(false);
  const chipLang = lang === 'en' ? 'en' : 'ku';
  useEffect(() => {
    if (!tp) return;
    const html = markersToChips(tp.body, chipLang);
    setForm(tp); setBody(html); setStart(html); setVersion((v) => v + 1);
  }, [tp?.id, lang]); // eslint-disable-line react-hooks/exhaustive-deps
  const forWord = (a: LetterTemplate['applies_to']) => (a === 'engineer' ? l('ltForEngineers') : a === 'bureau' ? l('ltForBureaus') : l('ltForAnyone'));
  const scopes: [FieldScope, LtKey][] = [['engineer', 'ltFieldsEngineer'], ['bureau', 'ltFieldsBureau'], ['letter', 'ltFieldsLetter']];
  const shownScopes = scopes.filter(([s]) => s === 'letter' || !form || form.applies_to === 'any' || form.applies_to === s);
  const set = (c: Partial<LetterTemplate>) => form && setForm({ ...form, ...c });
  const dirty = !!form && !!tp && (form.id === 0 || body !== start || JSON.stringify({ ...form, body: '' }) !== JSON.stringify({ ...tp, body: '' }));

  // The dialog's Save button saves this template.
  const latest = useRef({ form, body });
  latest.current = { form, body };
  useEffect(() => {
    register(form ? {
      dirty,
      save: async () => {
        const f = latest.current.form!;
        const payload = {
          name: f.name, name_en: f.name_en || null, applies_to: f.applies_to, language: f.language, subject: f.subject,
          body: chipsToMarkers(latest.current.body), recipient_id: f.recipient_id, valid_days: f.valid_days,
          fee: f.fee && Number(f.fee) > 0 ? Number(f.fee) : null, active: f.active,
        };
        const id = f.id
          ? (await api.put<Single<{ id: number }>>(`/letter-templates/${f.id}`, payload), f.id)
          : (await api.post<Single<{ id: number }>>('/letter-templates', payload)).data.id;
        await queryClient.invalidateQueries({ queryKey: ['letter-templates'] });
        setSel(id);
        setStart(latest.current.body);
        setForm((x) => (x ? { ...x, id } : x));
      },
    } : null);
  }, [form, body, dirty, register, queryClient]);
  useEffect(() => () => register(null), [register]);

  return (
    <div className="lt-tpl">
      <div className="lt-tpl-list">
        <div className="row" style={{ padding: '0 0 8px' }}><Button size="sm" icon="plus" onClick={() => setSel(0)} disabled={sel === 0}>{l('ltNewTemplate')}</Button></div>
        {sel === 0 && (
          <button type="button" className="lt-tpl-item on">
            <Icon name="plus" size={16} />
            <span className="col grow" style={{ minWidth: 0 }}><b>{form?.name || l('ltNewTemplate')}</b><span className="muted small">{l('ltUnsaved')}</span></span>
          </button>
        )}
        {list.map((x) => (
          <button key={x.id} type="button" className={`lt-tpl-item ${sel !== 0 && tp?.id === x.id ? 'on' : ''}`} onClick={() => setSel(x.id)}>
            <Icon name={x.applies_to === 'bureau' ? 'building' : x.applies_to === 'engineer' ? 'user' : 'users'} size={16} />
            <span className="col grow" style={{ minWidth: 0 }}>
              <b>{lang === 'en' ? x.name_en || x.name : x.name}</b>
              <span className="muted small">{forWord(x.applies_to)} · {x.language === 'en' ? 'English' : x.language === 'ar' ? 'عربي' : 'کوردی'} · {l('ltUsed')} {number(x.used)} {l('ltTimes')}</span>
            </span>
            {!x.active && <Chip tone="mute">{l('ltOff')}</Chip>}
          </button>
        ))}
      </div>
      {form && (
        <div className="lt-tpl-edit">
          <div className="grid-3">
            <TextField label={l('ltTemplateName')} value={form.name} onValue={(v) => set({ name: v })} />
            <TextField label={`${l('ltTemplateName')} (English)`} ltr value={form.name_en ?? ''} onValue={(v) => set({ name_en: v })} />
            <TextField label={l('ltSubject')} value={form.subject} onValue={(v) => set({ subject: v })} />
          </div>
          <div className="lt-tpl-row2">
            <div className="field"><label>{l('ltAppliesTo')}</label>
              <Segmented value={form.applies_to} onValue={(v) => set({ applies_to: v })} options={[{ value: 'engineer', label: l('ltForEngineers') }, { value: 'bureau', label: l('ltForBureaus') }, { value: 'any', label: l('ltForAnyone') }]} />
            </div>
            <SelectField label={l('ltLanguage')} value={form.language} onValue={(v) => set({ language: v as LetterTemplate['language'] })} options={[{ value: 'ku', label: l('ltKurdish') }, { value: 'en', label: l('ltEnglish') }, { value: 'ar', label: l('ltArabic') }]} />
            <SelectField label={l('ltDefaultRecipient')} value={form.recipient_id ? String(form.recipient_id) : ''} placeholder="—" onValue={(v) => set({ recipient_id: v ? Number(v) : null })} options={[{ value: '', label: '—' }, ...recipients.map((r) => ({ value: String(r.id), label: r.name }))]} />
            <TextField label={l('ltValidDays')} ltr value={form.valid_days ? String(form.valid_days) : ''} onValue={(v) => set({ valid_days: Number(v.replace(/\D/g, '')) || null })} />
            <TextField label={`${l('ltFee')} (IQD)`} ltr value={form.fee ? String(Number(form.fee)) : ''} onValue={(v) => set({ fee: v.replace(/[^\d]/g, '') || null })} placeholder={l('ltNoFee')} />
          </div>
          <div className="lt-tpl-body">
            <div className="col grow" style={{ minWidth: 0, gap: 6 }}>
              <RichEditor value={body} version={version} onValue={setBody} dir={form.language === 'en' ? 'ltr' : 'rtl'} minHeight={300}
                extra={<Button size="sm" icon="eye" onClick={() => setShowPreview(!showPreview)}>{l('ltSamplePreview')}</Button>} />
              <div className="muted small row" style={{ gap: 6 }}><Icon name="info" size={14} /><span className="grow">{l('ltOldVersions')}</span><Checkbox label={l('ltTemplateOff')} checked={form.active} onValue={(v) => set({ active: v })} /></div>
            </div>
            <div className="lt-fields">
              <b>{l('ltInsertField')}</b>
              <span className="muted small">{l('ltFieldsHint')}</span>
              {shownScopes.map(([s, label]) => (
                <div key={s} className="col" style={{ gap: 5 }}>
                  <span className="lt-fields-head">{l(label)}</span>
                  <div className="lt-fields-wrap">
                    {FIELDS.filter((x) => x.scope === s).map((x) => (
                      <button key={x.key} type="button" className="lt-field" onMouseDown={(e) => { e.preventDefault(); insertHtmlAtCursor(doc, `<span class="lt-field" contenteditable="false" data-f="${x.key}">${lang === 'en' ? x.en : x.ku}</span>&nbsp;`); }}>
                        {lang === 'en' ? x.en : x.ku}
                      </button>
                    ))}
                  </div>
                </div>
              ))}
            </div>
            {showPreview && (
              <div className="lt-preview" style={{ width: 360 }}>
                <div className="lt-preview-scroll"><LetterSheet scale={0.42} data={{
                  number: '2026/0154', date: new Date().toISOString().slice(0, 10), recipient: SAMPLE['letter.recipient'], subject: form.subject,
                  body: fillTemplate(chipsToMarkers(body), SAMPLE, chipLang), copies_to: [], signer: signers.find((s) => s.is_default) ?? null,
                  language: form.language, status: 'issued', verify_code: 'K7Q4-M2XP', verify_url: null, valid_until: null, images: true,
                }} /></div>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

/* ---- Recipients --------------------------------------------------------- */

type RecipientForm = { id: number; name: string; name_en: string; address: string; active: boolean };

function Recipients() {
  const l = useLetterText();
  const { number } = useI18n();
  const rows = useRecipients().data ?? [];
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
      <div className="row" style={{ gap: 8 }}><Button icon="plus" onClick={() => open(null)}>{l('ltNewRecipient')}</Button><Button icon="edit" disabled={!chosen} onClick={() => open(chosen)}>{l('ltEdit')}</Button></div>
      <DataTable label={l('ltRecipients')} columns={columns} rows={rows} rowKey={(r) => r.id} selected={sel} onSelect={(r) => setSel(r.id)} onOpen={(r) => open(r)} />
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

type SignerForm = { id: number; name: string; title: string; name_en: string; title_en: string; branch_id: number | null; is_default: boolean; active: boolean; signature: string | null; stamp: string | null };

const MAX_IMAGE = 400_000;

/** A picked image made small enough for the server (at most 900x450, PNG keeps a clear background). */
async function imageData(file: File): Promise<string | null> {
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

function Signers() {
  const l = useLetterText();
  const lookups = useLookups();
  const toast = useToast();
  const { t } = useI18n();
  const queryClient = useQueryClient();
  const rows = useSigners(true).data ?? [];
  const num = useNumbering().data;
  const [edit, setEdit] = useState<SignerForm | null>(null);
  const open = (s: Signer | null) => setEdit(s
    ? { id: s.id, name: s.name, title: s.title, name_en: s.name_en ?? '', title_en: s.title_en ?? '', branch_id: s.branch_id, is_default: s.is_default, active: s.active ?? true, signature: s.signature_url, stamp: s.stamp_url }
    : { id: 0, name: '', title: '', name_en: '', title_en: '', branch_id: null, is_default: rows.length === 0, active: true, signature: null, stamp: null });
  const setImages = async (v: boolean) => {
    try {
      await api.put('/letter-settings', { print_images: v });
      await queryClient.invalidateQueries({ queryKey: ['letter-numbering'] });
    } catch (e) { toast(errorOf(e, t('error')), 'bad'); }
  };
  return (
    <div className="col" style={{ gap: 12 }}>
      <div className="row" style={{ gap: 8 }}><Button icon="plus" onClick={() => open(null)}>{l('ltNewSigner')}</Button><span className="grow" /><Checkbox label={l('ltPrintSignature')} checked={num?.print_images ?? true} onValue={(v) => void setImages(v)} /></div>
      <div className="lt-signers">
        {rows.map((s: Signer) => (
          <div key={s.id} className="lt-signer" style={s.active === false ? { opacity: 0.6 } : undefined}>
            <div className="row" style={{ gap: 8 }}>
              <b className="grow">{s.name}</b>
              {s.is_default && <Chip tone="info">{l('ltDefault')}</Chip>}
              {s.active === false && <Chip tone="mute">{l('ltOff')}</Chip>}
            </div>
            <span>{s.title}</span>
            <span className="muted small ltr" style={{ textAlign: 'start' }}>{[s.name_en, s.title_en].filter(Boolean).join(' · ') || '—'}</span>
            <span className="muted small">{l('ltBranch')}: {s.branch_id ? lookups.label('branches', s.branch_id) : l('ltAllBranches')}</span>
            <div className="lt-signer-imgs">
              <div><span className="muted small">{l('ltSignature')}</span>{s.signature_url ? <img src={s.signature_url} alt="" /> : <i />}</div>
              <div><span className="muted small">{l('ltStamp')}</span>{s.stamp_url ? <img src={s.stamp_url} alt="" /> : <i />}</div>
            </div>
            <div className="row" style={{ gap: 6 }}><Button size="sm" icon="edit" onClick={() => open(s)}>{l('ltEdit')}</Button></div>
          </div>
        ))}
      </div>
      {edit && <SignerDialog value={edit} onClose={() => setEdit(null)} />}
    </div>
  );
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

function SignerDialog({ value, onClose }: { value: SignerForm; onClose: () => void }) {
  const l = useLetterText();
  const { t } = useI18n();
  const toast = useToast();
  const lookups = useLookups();
  const queryClient = useQueryClient();
  const [f, setF] = useState(value);
  const [busy, setBusy] = useState(false);
  const set = (c: Partial<SignerForm>) => setF({ ...f, ...c });
  const save = async () => {
    setBusy(true);
    try {
      const payload: Record<string, unknown> = { name: f.name, title: f.title, name_en: f.name_en || null, title_en: f.title_en || null, branch_id: f.branch_id, is_default: f.is_default, active: f.active };
      // Images are sent only when they changed (they are large).
      if (f.signature !== value.signature) payload.signature = f.signature;
      if (f.stamp !== value.stamp) payload.stamp = f.stamp;
      if (f.id) await api.put(`/letter-signers/${f.id}`, payload); else await api.post('/letter-signers', payload);
      await queryClient.invalidateQueries({ queryKey: ['letter-signers'] });
      toast(l('ltSaved'));
      onClose();
    } catch (e) { toast(errorOf(e, t('error')), 'bad'); } finally { setBusy(false); }
  };
  return (
    <Dialog icon="stamp" title={f.id ? l('ltEditSigner') : l('ltNewSigner')} width={640} closeOnOverlay={false} onClose={onClose}
      footer={<><span className="muted small">{l('ltImageHint')}</span><span className="grow" /><Button onClick={onClose}>{t('cancel')}</Button><Button variant="primary" icon="save" busy={busy} disabled={!f.name.trim() || !f.title.trim()} onClick={() => void save()}>{t('save')}</Button></>}>
      <div className="col" style={{ gap: 10 }}>
        <div className="grid-2">
          <TextField label={l('ltNameKu')} value={f.name} onValue={(v) => set({ name: v })} />
          <TextField label={l('ltSignerTitle')} value={f.title} onValue={(v) => set({ title: v })} />
          <TextField label={l('ltNameEn')} ltr value={f.name_en} onValue={(v) => set({ name_en: v })} />
          <TextField label={l('ltTitleEn')} ltr value={f.title_en} onValue={(v) => set({ title_en: v })} />
        </div>
        <SelectField label={l('ltBranch')} value={f.branch_id ? String(f.branch_id) : ''} onValue={(v) => set({ branch_id: v ? Number(v) : null })} options={[{ value: '', label: l('ltAllBranches') }, ...lookups.options('branches')]} />
        <div className="grid-2">
          <ImagePick label={l('ltSignature')} value={f.signature} onValue={(v) => set({ signature: v })} />
          <ImagePick label={l('ltStamp')} value={f.stamp} onValue={(v) => set({ stamp: v })} />
        </div>
        <div className="row" style={{ gap: 18 }}>
          <Checkbox label={l('ltMakeDefault')} checked={f.is_default} onValue={(v) => set({ is_default: v })} />
          <Checkbox label={l('ltActive')} checked={f.active} onValue={(v) => set({ active: v })} />
        </div>
      </div>
    </Dialog>
  );
}

/* ---- Numbering ---------------------------------------------------------- */

function Numbering({ register }: { register: Register }) {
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
  useEffect(() => {
    register({
      dirty,
      save: async () => {
        await api.put('/letter-settings', { prefix, start_at: Math.max(1, Number(startAt) || 1), restart_yearly: restart, require_approval: approval, block_fees: block });
        await queryClient.invalidateQueries({ queryKey: ['letter-numbering'] });
      },
    });
  }, [dirty, prefix, startAt, restart, approval, block, register, queryClient]);
  useEffect(() => () => register(null), [register]);
  return (
    <div className="col" style={{ gap: 14, maxWidth: 640 }}>
      <div className="lt-numbox">
        <span className="muted small">{l('ltExample')}</span>
        <b className="ltr">{example}</b>
        <span className="muted small">{l('ltLastIssued')}: <span className="ltr">{n?.last_issued ?? '—'}</span> · {l('ltNumberNext')}: <b className="ltr">{n?.next}</b></span>
      </div>
      <div className="grid-2">
        <TextField label={l('ltPrefix')} ltr value={prefix} onValue={(v) => setPrefix(v.replace(/[^A-Za-z0-9/-]/g, '').slice(0, 12))} placeholder="KEU-" />
        <TextField label={l('ltStartAt')} ltr value={startAt} onValue={(v) => setStartAt(v.replace(/\D/g, ''))} hint={l('ltStartAtHint')} />
      </div>
      <Checkbox label={l('ltRestartYearly')} checked={restart} onValue={setRestart} />
      <Checkbox label={l('ltRequireApproval')} checked={approval} onValue={setApproval} />
      <div className="col" style={{ gap: 2 }}>
        <Checkbox label={l('ltBlockFees')} checked={block} onValue={setBlock} />
        <span className="muted small" style={{ paddingInlineStart: 26 }}>{l('ltBlockFeesHint')}</span>
      </div>
    </div>
  );
}
