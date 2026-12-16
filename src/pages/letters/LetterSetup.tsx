import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from 'react';
import { useI18n } from '../../lib/i18n';
import { useLookups } from '../../lib/lookups';
import { Button, Checkbox, Chip, Segmented, SelectField, TextField } from '../../ui/controls';
import { DataTable, type Column } from '../../ui/DataTable';
import { Icon, type IconName } from '../../ui/Icon';
import { NavItem } from '../../ui/layout';
import { Dialog, SectionTitle, SideLayout, useHost } from '../../ui/popups';
import { LetterSheet } from './LetterSheet';
import { RichEditor, insertHtmlAtCursor } from './RichEditor';
import { FIELDS, fillTemplate, markersToChips, useNumbering, useRecipients, useSigners, useTemplates, type FieldScope, type LetterTemplate, type Recipient, type Signer } from './letters';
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

function LetterSetupDialog({ first, onClose }: { first: SetupSection; onClose: () => void }) {
  const l = useLetterText();
  const { t } = useI18n();
  const [section, setSection] = useState(first);
  const cur = SECTIONS.find((s) => s.key === section)!;
  return (
    <Dialog large bare icon="gear" title={l('ltSetup')} onClose={onClose}
      footer={<><span className="grow" /><Button onClick={onClose}>{t('close')}</Button><Button variant="primary" icon="save">{t('save')}</Button></>}>
      <SideLayout fill nav={SECTIONS.map((s) => <NavItem key={s.key} icon={s.icon} label={l(s.label)} active={section === s.key} onClick={() => setSection(s.key)} />)}>
        <SectionTitle icon={cur.icon} title={l(cur.label)} hint={l(cur.hint)} />
        {section === 'templates' && <Templates />}
        {section === 'recipients' && <Recipients />}
        {section === 'signers' && <Signers />}
        {section === 'numbering' && <Numbering />}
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

function Templates() {
  const l = useLetterText();
  const { lang, number } = useI18n();
  const { doc } = useHost();
  const list = useTemplates().data ?? [];
  const recipients = useRecipients().data ?? [];
  const signers = useSigners().data ?? [];
  const [sel, setSel] = useState<number | null>(null);
  const tp = list.find((x) => x.id === sel) ?? list[0] ?? null;
  const [form, setForm] = useState<LetterTemplate | null>(null);
  const [version, setVersion] = useState(0);
  const [body, setBody] = useState('');
  const [showPreview, setShowPreview] = useState(false);
  useEffect(() => { if (tp) { setForm(tp); setBody(markersToChips(tp.body, lang === 'en' ? 'en' : 'ku')); setVersion((v) => v + 1); } }, [tp?.id, lang]); // eslint-disable-line react-hooks/exhaustive-deps
  const forWord = (a: LetterTemplate['applies_to']) => (a === 'engineer' ? l('ltForEngineers') : a === 'bureau' ? l('ltForBureaus') : l('ltForAnyone'));
  const scopes: [FieldScope, LtKey][] = [['engineer', 'ltFieldsEngineer'], ['bureau', 'ltFieldsBureau'], ['letter', 'ltFieldsLetter']];
  const shownScopes = scopes.filter(([s]) => s === 'letter' || !form || form.applies_to === 'any' || form.applies_to === s);
  const set = (c: Partial<LetterTemplate>) => form && setForm({ ...form, ...c });

  return (
    <div className="lt-tpl">
      <div className="lt-tpl-list">
        <div className="row" style={{ padding: '0 0 8px' }}><Button size="sm" icon="plus">{l('ltNewTemplate')}</Button></div>
        {list.map((x) => (
          <button key={x.id} type="button" className={`lt-tpl-item ${tp?.id === x.id ? 'on' : ''}`} onClick={() => setSel(x.id)}>
            <Icon name={x.applies_to === 'bureau' ? 'building' : x.applies_to === 'engineer' ? 'user' : 'users'} size={16} />
            <span className="col grow" style={{ minWidth: 0 }}>
              <b>{lang === 'en' ? x.name_en || x.name : x.name}</b>
              <span className="muted small">{forWord(x.applies_to)} · {x.language === 'en' ? 'English' : x.language === 'ar' ? 'عربي' : 'کوردی'} · {l('ltUsed')} {number(x.used)} {l('ltTimes')}</span>
            </span>
            {!x.active && <Chip tone="mute">{lang === 'ku' ? 'ناچالاک' : 'Off'}</Chip>}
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
            <SelectField label={l('ltDefaultRecipient')} value={form.recipient_id ? String(form.recipient_id) : ''} placeholder="—" onValue={(v) => set({ recipient_id: v ? Number(v) : null })} options={recipients.map((r) => ({ value: String(r.id), label: r.name }))} />
            <>
              <TextField label={l('ltValidDays')} ltr value={form.valid_days ? String(form.valid_days) : ''} onValue={(v) => set({ valid_days: Number(v) || null })} />
              <TextField label={`${l('ltFee')} (IQD)`} ltr value={form.fee ? String(Number(form.fee)) : ''} onValue={(v) => set({ fee: v || null })} placeholder={l('ltNoFee')} />
            </>
          </div>
          <div className="lt-tpl-body">
            <div className="col grow" style={{ minWidth: 0, gap: 6 }}>
              <RichEditor value={body} version={version} onValue={setBody} dir={form.language === 'en' ? 'ltr' : 'rtl'} minHeight={300}
                extra={<Button size="sm" icon="eye" onClick={() => setShowPreview(!showPreview)}>{l('ltSamplePreview')}</Button>} />
              <div className="muted small row" style={{ gap: 6 }}><Icon name="info" size={14} />{l('ltOldVersions')}</div>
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
                  number: '2026/0154', date: '2026-12-16', recipient: SAMPLE['letter.recipient'], subject: form.subject,
                  body: fillTemplate(form.body, SAMPLE, lang === 'en' ? 'en' : 'ku'), copies_to: [], signer: signers.find((s) => s.is_default) ?? null,
                  language: form.language, status: 'issued', verify_code: 'K7Q4-M2XP', verify_url: 'https://keu.apps.hostkurd.com/verify/K7Q4M2XP', valid_until: null, images: true,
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

function Recipients() {
  const l = useLetterText();
  const { lang, number } = useI18n();
  const rows = useRecipients().data ?? [];
  const [sel, setSel] = useState<number | null>(null);
  const columns: Column<Recipient>[] = [
    { key: 'name', label: l('ltRecipient'), width: '36%', render: (r) => <b>{r.name}</b> },
    { key: 'en', label: 'English', width: '28%', ltr: true, render: (r) => r.name_en ?? '' },
    { key: 'address', label: l('ltAddress'), width: '20%', render: (r) => r.address ?? '' },
    { key: 'used', label: l('ltLettersSent'), width: '10%', ltr: true, render: (r) => number(r.used) },
    { key: 'active', label: '', width: '6%', render: (r) => (r.active ? <Chip tone="ok">{lang === 'ku' ? 'چالاک' : 'On'}</Chip> : <Chip tone="mute">{lang === 'ku' ? 'ناچالاک' : 'Off'}</Chip>) },
  ];
  return (
    <div className="col" style={{ gap: 10, minHeight: 0, flex: 1 }}>
      <div className="row" style={{ gap: 8 }}><Button icon="plus">{l('ltNewRecipient')}</Button><Button icon="edit" disabled={!sel}>{lang === 'ku' ? 'دەستکاری' : 'Edit'}</Button></div>
      <DataTable label={l('ltRecipients')} columns={columns} rows={rows} rowKey={(r) => r.id} selected={sel} onSelect={(r) => setSel(r.id)} />
    </div>
  );
}

/* ---- Signers ------------------------------------------------------------ */

function Signers() {
  const l = useLetterText();
  const { lang } = useI18n();
  const lookups = useLookups();
  const rows = useSigners().data ?? [];
  const num = useNumbering().data;
  return (
    <div className="col" style={{ gap: 12 }}>
      <div className="row" style={{ gap: 8 }}><Button icon="plus">{l('ltNewSigner')}</Button><span className="grow" /><Checkbox label={l('ltPrintSignature')} checked={num?.print_images ?? true} onValue={() => {}} /></div>
      <div className="lt-signers">
        {rows.map((s: Signer) => (
          <div key={s.id} className="lt-signer">
            <div className="row" style={{ gap: 8 }}>
              <b className="grow">{s.name}</b>
              {s.is_default && <Chip tone="info">{l('ltDefault')}</Chip>}
            </div>
            <span>{s.title}</span>
            <span className="muted small ltr" style={{ textAlign: 'start' }}>{s.name_en} · {s.title_en}</span>
            <span className="muted small">{l('ltBranch')}: {s.branch_id ? lookups.label('branches', s.branch_id) : l('ltAllBranches')}</span>
            <div className="lt-signer-imgs">
              <div><span className="muted small">{l('ltSignature')}</span>{s.signature_url ? <img src={s.signature_url} alt="" /> : <i />}</div>
              <div><span className="muted small">{l('ltStamp')}</span>{s.stamp_url ? <img src={s.stamp_url} alt="" /> : <i />}</div>
            </div>
            <div className="row" style={{ gap: 6 }}><Button size="sm" icon="edit">{lang === 'ku' ? 'دەستکاری' : 'Edit'}</Button><Button size="sm" icon="image">{l('ltUploadImage')}</Button></div>
          </div>
        ))}
      </div>
    </div>
  );
}

/* ---- Numbering ---------------------------------------------------------- */

function Numbering() {
  const l = useLetterText();
  const n = useNumbering().data;
  const [prefix, setPrefix] = useState('');
  const [startAt, setStartAt] = useState('1');
  const [restart, setRestart] = useState(true);
  const [block, setBlock] = useState(false);
  useEffect(() => { if (n) { setPrefix(n.prefix); setStartAt(String(n.start_at)); setRestart(n.restart_yearly); setBlock(n.block_fees); } }, [n]);
  const example = `${prefix}${new Date().getFullYear()}/${String(Number(startAt) || 1).padStart(4, '0')}`;
  return (
    <div className="col" style={{ gap: 14, maxWidth: 640 }}>
      <div className="lt-numbox">
        <span className="muted small">{l('ltExample')}</span>
        <b className="ltr">{example}</b>
        <span className="muted small">{l('ltLastIssued')}: <span className="ltr">{n?.last_issued ?? '—'}</span> · {l('ltNumberNext')}: <b className="ltr">{n?.next}</b></span>
      </div>
      <div className="grid-2">
        <TextField label={l('ltPrefix')} ltr value={prefix} onValue={setPrefix} placeholder="KEU-" />
        <TextField label={l('ltStartAt')} ltr value={startAt} onValue={setStartAt} hint={l('ltStartAtHint')} />
      </div>
      <Checkbox label={l('ltRestartYearly')} checked={restart} onValue={setRestart} />
      <Checkbox label={l('ltRequireApproval')} checked onValue={() => {}} />
      <div className="col" style={{ gap: 2 }}>
        <Checkbox label={l('ltBlockFees')} checked={block} onValue={setBlock} />
        <span className="muted small" style={{ paddingInlineStart: 26 }}>{l('ltBlockFeesHint')}</span>
      </div>
    </div>
  );
}
