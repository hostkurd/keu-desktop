import { useEffect, useRef, useState, type ReactNode } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { api } from '../../lib/api';
import { useAuth } from '../../lib/auth';
import { useI18n } from '../../lib/i18n';
import { Button, Checkbox, Chip, Segmented, Spinner, TextArea, TextField } from '../../ui/controls';
import { Icon, type IconName } from '../../ui/Icon';
import { Dialog, useToast } from '../../ui/popups';
import { SaveButtons, useSaver, useSaverHost } from '../settingsSave';
import { imageData } from './LetterSetup';
import { LetterSheet, type SheetData } from './LetterSheet';
import { errorOf, useNumbering, useOffices, type LetterHead, type NumberingSettings, type Office, type Signer } from './letters';
import { useLetterText } from './text';

type Person = { name: string; title: string; name_en: string; title_en: string; signature: string | null; stamp: string | null };
type Role = 'manager' | 'acting' | 'secretary';
type OfficeForm = LetterHead & { manager: Person; acting: Person; hasActing: boolean; secretary: Person };

const person = (s: Signer | null): Person => ({
  name: s?.name ?? '', title: s?.title ?? '', name_en: s?.name_en ?? '', title_en: s?.title_en ?? '',
  signature: s?.signature_url ?? null, stamp: s?.stamp_url ?? null,
});
export const headOf = (o: LetterHead): LetterHead => ({ line_ku: o.line_ku, line_en: o.line_en, address_ku: o.address_ku, address_en: o.address_en, phone: o.phone, email: o.email, website: o.website });
/** There is one secretary, so only the name has to be typed. */
const SECRETARY: Person = { ...person(null), title: 'سکرتێری یەکێتی ئەندازیارانی کوردستان', title_en: 'Secretary of the Kurdistan Engineers Union' };
const formOf = (o: Office): OfficeForm => ({ ...headOf(o), manager: person(o.manager), acting: person(o.acting), hasActing: !!o.acting, secretary: o.secretary ? person(o.secretary) : SECRETARY });
const filled = (p: Person) => p.name.trim() !== '' && p.title.trim() !== '';
const empty = (p: Person) => p.name.trim() === '' && p.title.trim() === '';

/** The office's name in the app's language. */
export function useOfficeName() {
  const { lang } = useI18n();
  const l = useLetterText();
  return (o: Office | null | undefined) => (!o ? '' : o.key === 'head' ? l('ltHeadOffice') : lang === 'en' ? o.name_en || o.name_ku : o.name_ku);
}

/* ---- Building blocks of the Letters settings pages ------------------------ */

/** Shown on every Letters page to someone who may look but not change. */
export function ReadOnlyBar() {
  const l = useLetterText();
  return <div className="ls-readonly"><Icon name="lock" size={15} /><span>{l('ltSetReadOnly')}</span></div>;
}

const FOLDED = 'keu.settings.cards';
const foldedCards = (): string[] => {
  try { const v: unknown = JSON.parse(localStorage.getItem(FOLDED) ?? '[]'); return Array.isArray(v) ? v as string[] : []; } catch { return []; }
};

/**
 * A titled group of settings (like a Windows group box). With `fold` (its own
 * key) the header folds it, and each PC remembers that. `summary` shows beside
 * the title while it is folded; `keepOpen` shows it anyway (something in it has
 * to be corrected).
 */
export function Card({ icon, title, hint, extra, fold, summary, keepOpen, children }: {
  icon: IconName; title: ReactNode; hint?: ReactNode; extra?: ReactNode; fold?: string; summary?: ReactNode; keepOpen?: boolean; children?: ReactNode;
}) {
  const [folded, setFolded] = useState(() => !!fold && foldedCards().includes(fold));
  const open = !fold || !folded || !!keepOpen;
  const change = (v: boolean) => {
    if (!fold || (v && keepOpen)) return;
    setFolded(v);
    const rest = foldedCards().filter((k) => k !== fold);
    localStorage.setItem(FOLDED, JSON.stringify(v ? [...rest, fold] : rest));
  };
  const heading = <><Icon name={icon} size={16} /><span className="col grow" style={{ gap: 1 }}><b>{title}</b>{open && hint && <span className="muted small">{hint}</span>}</span></>;
  return (
    <section className={`ls-card ${open ? '' : 'folded'}`}>
      <header>
        {fold
          ? <button type="button" className="ls-fold" aria-expanded={open} onClick={() => change(open)}>{heading}{!open && summary && <span className="muted">{summary}</span>}</button>
          : heading}
        {/* Using a control of a folded card opens it, so its result is seen. */}
        {extra && <div onClick={() => { if (!open) change(false); }}>{extra}</div>}
        {fold && <button type="button" className="ls-fold-arrow" tabIndex={-1} aria-hidden="true" onClick={() => change(open)}><Icon name="chevd" size={14} /></button>}
      </header>
      {open && children && <div className="ls-card-body">{children}</div>}
    </section>
  );
}

/** A label on the side and its value (one or two inputs: Kurdish, English). */
export function Prop({ label, children, top }: { label: ReactNode; children: ReactNode; top?: boolean }) {
  return <div className={`ls-prop ${top ? 'top' : ''}`}><label>{label}</label><div className="ls-prop-v">{children}</div></div>;
}

/** The "Kurdish | English" heads over two-language rows. */
export function LangHeads() {
  const l = useLetterText();
  return <div className="ls-prop ls-langs"><span /><div className="ls-prop-v"><span>{l('ltInKurdish')}</span><span>{l('ltInEnglish')}</span></div></div>;
}

/** A fixed-size picture box with Choose / Remove under it. */
export function ImageTile({ label, value, onValue, disabled }: { label: string; value: string | null; onValue: (v: string | null) => void; disabled?: boolean }) {
  const l = useLetterText();
  const toast = useToast();
  const input = useRef<HTMLInputElement>(null);
  const pick = async (file: File | undefined) => {
    if (!file) return;
    const data = await imageData(file).catch(() => null);
    if (data) onValue(data); else toast(l('ltImageTooBig'), 'bad');
  };
  return (
    <div className="ls-img">
      <span className="small">{label}</span>
      <button type="button" className="ls-img-box" disabled={disabled} onClick={() => input.current?.click()} title={l('ltChooseImage')}>
        {value ? <img src={value} alt="" /> : <span className="muted small">{l('ltNoPicture')}</span>}
      </button>
      {!disabled && (
        <div className="row" style={{ gap: 4 }}>
          <Button size="sm" onClick={() => input.current?.click()}>{l('ltChoose')}</Button>
          {value && <Button size="sm" icon="trash" onClick={() => onValue(null)} title={l('ltRemoveImage')} />}
        </div>
      )}
      <input ref={input} type="file" accept="image/png,image/jpeg,image/webp" hidden onChange={(e) => { void pick(e.target.files?.[0]); e.target.value = ''; }} />
    </div>
  );
}

/** The live letter on the right of a settings page. */
function PreviewPane({ data, paper, lang, onLang }: { data: SheetData; paper?: Parameters<typeof LetterSheet>[0]['paper']; lang?: 'ku' | 'en'; onLang?: (v: 'ku' | 'en') => void }) {
  const l = useLetterText();
  return (
    <aside className="ls-preview">
      <div className="row" style={{ gap: 8, minHeight: 30 }}>
        <b className="small grow">{l('ltPreview')}</b>
        {lang && onLang && <div style={{ width: 150 }}><Segmented value={lang} onValue={onLang} options={[{ value: 'ku', label: 'کوردی' }, { value: 'en', label: 'English' }]} /></div>}
      </div>
      <div className="ls-sheet"><LetterSheet data={data} scale={0.43} paper={paper} /></div>
    </aside>
  );
}

/** The lines, address and contact an office prints on its letters. */
export function LetterheadFields({ f, set, website, disabled: ro }: { f: LetterHead; set: (c: Partial<LetterHead>) => void; website?: boolean; disabled?: boolean }) {
  const l = useLetterText();
  return (
    <>
      <LangHeads />
      <Prop label={l('ltLineUnder')}>
        <TextField value={f.line_ku} onValue={(v) => set({ line_ku: v })} disabled={ro} />
        <TextField ltr value={f.line_en} onValue={(v) => set({ line_en: v })} disabled={ro} />
      </Prop>
      <Prop label={l('ltAddress')}>
        <TextField value={f.address_ku} onValue={(v) => set({ address_ku: v })} disabled={ro} />
        <TextField ltr value={f.address_en} onValue={(v) => set({ address_en: v })} disabled={ro} />
      </Prop>
      <Prop label={l('ltPhone')}><TextField ltr value={f.phone} onValue={(v) => set({ phone: v })} disabled={ro} fieldClass="ls-one" /></Prop>
      <Prop label={l('ltEmail')}><TextField ltr value={f.email} onValue={(v) => set({ email: v })} disabled={ro} fieldClass="ls-one" /></Prop>
      {website && <Prop label={l('ltWebsite')}><TextField ltr value={f.website} onValue={(v) => set({ website: v })} disabled={ro} fieldClass="ls-one" /></Prop>}
    </>
  );
}

/* ---- One office: its people, and a branch's letterhead -------------------- */

/**
 * The people of one office with a live letter beside it. The head office
 * (Settings › General settings) has the head and the secretary of the union;
 * its letterhead is on the Styles page. A branch (Branches page, Admin ›
 * Lists) has its manager and its own letterhead. It saves with its window's
 * Save button.
 */
function OfficeEditor({ office }: { office: Office }) {
  const l = useLetterText();
  const { lang } = useI18n();
  const { can } = useAuth();
  const queryClient = useQueryClient();
  const [f, setF] = useState<OfficeForm>(() => formOf(office));
  const [preview, setPreview] = useState<'ku' | 'en'>(lang === 'en' ? 'en' : 'ku');
  useEffect(() => setF(formOf(office)), [office]);
  const head = office.key === 'head';
  const ro = !can('letters.templates');
  const set = (c: Partial<OfficeForm>) => setF((o) => ({ ...o, ...c }));
  const setPerson = (role: Role, c: Partial<Person>) => setF((o) => ({ ...o, [role]: { ...o[role], ...c } }));

  const saved = formOf(office);
  const dirty = JSON.stringify(f) !== JSON.stringify(saved);
  const managerOk = empty(f.manager) || filled(f.manager);
  const actingOk = !f.hasActing || filled(f.acting);
  const secretaryOk = f.secretary.name.trim() === '' || filled(f.secretary);

  const payloadOf = (role: Role, now: Person, before: Person, on: boolean) => {
    if (!on || !filled(now)) return null;
    const p: Record<string, unknown> = { name: now.name, title: now.title, name_en: now.name_en || null, title_en: now.title_en || null };
    // Images go only when they changed (they are large).
    if (now.signature !== before.signature || !office[role]) p.signature = now.signature;
    if (now.stamp !== before.stamp || !office[role]) p.stamp = now.stamp;
    return p;
  };
  useSaver(ro ? null : {
    dirty,
    valid: managerOk && actingOk && (!head || secretaryOk),
    undo: () => setF(saved),
    save: async () => {
      await api.put(`/letter-offices/${office.key}`, {
        ...(head
          ? { secretary: payloadOf('secretary', f.secretary, saved.secretary, true) }
          : { line_ku: f.line_ku, line_en: f.line_en, address_ku: f.address_ku, address_en: f.address_en, phone: f.phone, email: f.email }),
        manager: payloadOf('manager', f.manager, saved.manager, true),
        acting: payloadOf('acting', f.acting, saved.acting, f.hasActing),
      });
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['letter-offices'] }),
        queryClient.invalidateQueries({ queryKey: ['letter-signers'] }),
        queryClient.invalidateQueries({ queryKey: ['letter-numbering'] }),
        // The pre-registration form prints the head and the secretary.
        queryClient.invalidateQueries({ queryKey: ['registrations', 'settings'] }),
      ]);
    },
  });

  const signerOf = (p: Person, role: 'manager' | 'acting'): Signer | null => (filled(p)
    ? { id: role === 'manager' ? 1 : 2, name: p.name, title: p.title, name_en: p.name_en || null, title_en: p.title_en || null, branch_id: office.branch_id, role, is_default: false, signature_url: p.signature, stamp_url: p.stamp }
    : null);
  const sample: SheetData = {
    number: `${new Date().getFullYear()}/0154`, date: new Date().toISOString().slice(0, 10),
    recipient: preview === 'en' ? 'Sulaymaniyah Municipality' : 'بەڕێوەبەرایەتی گشتی شارەوانییەکانی سلێمانی',
    subject: preview === 'en' ? 'Support' : 'پشتگیری',
    body: `<p>${preview === 'en' ? 'This is a sample letter to see the letterhead, signature and footer.' : 'ئەمە نموونەیەکی نووسراوە بۆ بینینی سەرپەڕە، واژوو و ژێرپەڕە.'}</p>`,
    copies_to: [], signer: signerOf(f.manager, 'manager'), language: preview, status: 'issued', verify_code: 'K7Q4-M2XP', verify_url: null, valid_until: null, images: true,
    head: f,
  };

  const personRows = (role: Role) => {
    const p = f[role];
    const bad = role === 'secretary' ? !secretaryOk : !filled(p) && !empty(p);
    const ph = role === 'secretary' ? SECRETARY.title : role === 'acting' ? (head ? 'بەڕێوەبەری یەکێتی بە وەکالەت' : 'بەڕێوەبەری لق بە وەکالەت') : head ? 'بەڕێوەبەری یەکێتی ئەندازیارانی کوردستان' : 'بەڕێوەبەری لق';
    return (
      <>
        <LangHeads />
        <Prop label={l('ltNameKu')}>
          <TextField value={p.name} onValue={(v) => setPerson(role, { name: v })} disabled={ro} />
          <TextField ltr value={p.name_en} onValue={(v) => setPerson(role, { name_en: v })} disabled={ro} />
        </Prop>
        <Prop label={l('ltSignerTitle')}>
          <TextField value={p.title} onValue={(v) => setPerson(role, { title: v })} disabled={ro} placeholder={ph} />
          <TextField ltr value={p.title_en} onValue={(v) => setPerson(role, { title_en: v })} disabled={ro} />
        </Prop>
        {bad && <Prop label=""><span className="ls-err">{l('ltMissingTitle')}</span></Prop>}
        <Prop label={l('ltImages')} top>
          <div className="ls-imgs">
            <ImageTile label={l('ltSignature')} value={p.signature} onValue={(v) => setPerson(role, { signature: v })} disabled={ro} />
            <ImageTile label={l('ltStamp')} value={p.stamp} onValue={(v) => setPerson(role, { stamp: v })} disabled={ro} />
          </div>
        </Prop>
      </>
    );
  };

  return (
    <div className="ls-page">
      <div className="ls-form">
        {ro && <ReadOnlyBar />}
        <Card fold={head ? 'head' : 'branch-manager'} summary={f.manager.name} keepOpen={!managerOk} icon="stamp" title={head ? l('ltKeuManager') : l('ltBranchManager')} hint={l(head ? 'ltKeuManagerHint' : 'ltManagerHint')}>
          {personRows('manager')}
        </Card>
        <Card fold={head ? 'head-acting' : 'branch-acting'} summary={f.hasActing && f.acting.name} keepOpen={!actingOk} icon="user" title={l('ltActingCard')} hint={l('ltActingHint')}
          extra={!ro && <Checkbox label={l('ltHasActing')} checked={f.hasActing} onValue={(v) => set({ hasActing: v })} />}>
          {f.hasActing ? personRows('acting') : <span className="muted small">{l('ltActingNone')}</span>}
        </Card>
        {head
          ? <Card fold="secretary" summary={f.secretary.name} keepOpen={!secretaryOk} icon="user" title={l('ltSecretary')} hint={l('ltSecretaryHint')}>{personRows('secretary')}</Card>
          : <Card fold="branch-letterhead" icon="letter" title={l('ltLetterhead')}><LetterheadFields f={f} set={set} disabled={ro} /></Card>}
      </div>
      <PreviewPane data={sample} lang={preview} onLang={setPreview} />
    </div>
  );
}

/** Settings › General settings › Head and secretary of KEU. */
export function HeadOfficePage() {
  const head = useOffices().data?.find((o) => o.key === 'head');
  return head ? <OfficeEditor office={head} /> : <Spinner />;
}

/** A branch's manager and letterhead (Admin › Lists › Branches, Settings › General settings › Branches). */
export function OfficeDialog({ officeKey, onClose }: { officeKey: string; onClose: () => void }) {
  const l = useLetterText();
  const { t } = useI18n();
  const offices = useOffices();
  const name = useOfficeName();
  const office = offices.data?.find((o) => o.key === officeKey) ?? null;
  const host = useSaverHost(l('ltOfficeSaved'), (e) => errorOf(e, t('error')));
  const Provider = host.Provider;
  return (
    <Dialog icon="stamp" title={office ? l('ltEditOfficeOf', { office: name(office) }) : l('ltEditOffice')} width={1180} height={780} bare closeOnOverlay={false} onClose={onClose}
      footer={<><SaveButtons saver={host.saver} busy={host.busy} onSave={() => void host.save()} unsavedText={l('ltUnsaved')} />{!host.saver && <span className="grow" />}<Button onClick={onClose}>{t('close')}</Button></>}>
      <Provider>{office ? <OfficeEditor office={office} /> : <Spinner />}</Provider>
    </Dialog>
  );
}

/* ---- Branches ------------------------------------------------------------- */

/** Settings › General settings › Branches: every branch's manager, opened in its own window. */
export function BranchesPage() {
  const l = useLetterText();
  const { number } = useI18n();
  const { can } = useAuth();
  const offices = useOffices().data ?? [];
  const name = useOfficeName();
  const [edit, setEdit] = useState<string | null>(null);
  return (
    <div className="ls-form ls-wide">
      {!can('letters.templates') && <ReadOnlyBar />}
      <Card icon="building" title={l('ltBranches')} hint={l('ltBranchesHint')}>
        <div className="of-list">
          {offices.filter((o) => o.key !== 'head').map((o) => (
            <button key={o.key} type="button" className="of-row" onClick={() => setEdit(o.key)}>
              <Icon name="building" size={18} />
              <span className="col grow" style={{ gap: 2, textAlign: 'start' }}>
                <b>{name(o)}</b>
                <span className="muted small">{o.line_ku || '—'}{o.phone ? ` · ${o.phone}` : ''}</span>
              </span>
              {o.manager
                ? <span className="col" style={{ gap: 2, textAlign: 'end' }}><span>{o.manager.name}</span><span className="muted small">{o.manager.title}</span></span>
                : <Chip tone="warn">{l('ltNoManager')}</Chip>}
              {o.acting && <Chip tone="info">{l('ltActing')}</Chip>}
              <span className="muted small" style={{ minWidth: 70, textAlign: 'end' }}>{l('ltOfficeLetters', { n: number(o.letters) })}</span>
              <Icon name={document.documentElement.dir === 'rtl' ? 'chevl' : 'chevr'} size={14} />
            </button>
          ))}
        </div>
      </Card>
      {edit && <OfficeDialog officeKey={edit} onClose={() => setEdit(null)} />}
    </div>
  );
}

/* ---- Paper and printing --------------------------------------------------- */

type Paper = Pick<NumberingSettings, 'footer_ku' | 'footer_en' | 'show_qr' | 'preprinted' | 'top_space_mm' | 'print_images'>;
const paperOf = (n: NumberingSettings): Paper => ({ footer_ku: n.footer_ku, footer_en: n.footer_en, show_qr: n.show_qr, preprinted: n.preprinted, top_space_mm: n.top_space_mm, print_images: n.print_images });

/** Settings › Letters › Paper and printing. */
export function PaperPage() {
  const l = useLetterText();
  const { can } = useAuth();
  const queryClient = useQueryClient();
  const n = useNumbering().data;
  const keuManager = useOffices().data?.find((o) => o.key === 'head')?.manager ?? null;
  const [f, setF] = useState<Paper | null>(null);
  useEffect(() => { if (n) setF(paperOf(n)); }, [n]);
  const ro = !can('letters.templates');
  const dirty = !!f && !!n && (Object.keys(f) as (keyof Paper)[]).some((k) => f[k] !== n[k]);
  useSaver(ro || !f ? null : {
    dirty,
    undo: () => n && setF(paperOf(n)),
    save: async () => {
      await api.put('/letter-settings', f);
      await queryClient.invalidateQueries({ queryKey: ['letter-numbering'] });
    },
  });
  if (!f || !n) return <Spinner />;
  const set = (c: Partial<Paper>) => setF({ ...f, ...c });
  const sample: SheetData = {
    number: `${new Date().getFullYear()}/0154`, date: new Date().toISOString().slice(0, 10), recipient: 'بەڕێوەبەرایەتی گشتی شارەوانییەکانی سلێمانی', subject: 'پشتگیری',
    body: `<p>${l('ltSampleBody')}</p>`, copies_to: [], signer: keuManager, language: 'ku', status: 'issued', verify_code: 'K7Q4-M2XP', verify_url: null, valid_until: null, images: true,
  };
  return (
    <div className="ls-page">
      <div className="ls-form">
        {ro && <ReadOnlyBar />}
        <Card fold="paper-footer" icon="list" title={l('ltFooter')} hint={l('ltFooterHint')}>
          <Prop label={l('ltInKurdish')} top><TextArea rows={2} style={{ resize: 'none' }} value={f.footer_ku} onValue={(v) => set({ footer_ku: v })} disabled={ro} fieldClass="ls-one" /></Prop>
          <Prop label={l('ltInEnglish')} top><TextArea rows={2} style={{ resize: 'none' }} dir="ltr" value={f.footer_en} onValue={(v) => set({ footer_en: v })} disabled={ro} fieldClass="ls-one" /></Prop>
        </Card>
        <Card fold="paper-printing" icon="print" title={l('ltPrintingCard')}>
          <div className="ls-checks">
            <Checkbox label={l('ltPrintSignature')} checked={f.print_images} onValue={(v) => set({ print_images: v })} disabled={ro} />
            <Checkbox label={l('ltShowQr')} checked={f.show_qr} onValue={(v) => set({ show_qr: v })} disabled={ro} />
          </div>
        </Card>
        <Card fold="paper-preprinted" icon="letter" title={l('ltLetterheadPaper')} hint={l('ltPreprintedHint')}>
          <div className="ls-checks">
            <Checkbox label={l('ltPreprinted')} checked={f.preprinted} onValue={(v) => set({ preprinted: v })} disabled={ro} />
          </div>
          {f.preprinted && (
            <Prop label={l('ltTopSpace')}>
              <TextField ltr value={String(f.top_space_mm)} onValue={(v) => set({ top_space_mm: Math.min(120, Number(v.replace(/\D/g, '')) || 0) })} disabled={ro} fieldClass="ls-short" />
            </Prop>
          )}
        </Card>
      </div>
      <PreviewPane data={sample} paper={f} />
    </div>
  );
}
