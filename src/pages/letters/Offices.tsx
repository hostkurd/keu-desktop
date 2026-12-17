import { useEffect, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { api, type Single } from '../../lib/api';
import { useAuth } from '../../lib/auth';
import { useI18n } from '../../lib/i18n';
import { Button, Checkbox, Chip, Segmented, Spinner, TextArea, TextField } from '../../ui/controls';
import { Icon } from '../../ui/Icon';
import { Dialog, useToast } from '../../ui/popups';
import { ImagePick } from './LetterSetup';
import { LetterSheet, type SheetData } from './LetterSheet';
import { errorOf, useNumbering, useOffices, type NumberingSettings, type Office, type Signer } from './letters';
import { useLetterText } from './text';

type Person = { name: string; title: string; name_en: string; title_en: string; signature: string | null; stamp: string | null };
type OfficeForm = {
  line_ku: string; line_en: string; address_ku: string; address_en: string; phone: string; email: string; website: string;
  manager: Person; acting: Person; hasActing: boolean;
};

const person = (s: Signer | null): Person => ({
  name: s?.name ?? '', title: s?.title ?? '', name_en: s?.name_en ?? '', title_en: s?.title_en ?? '',
  signature: s?.signature_url ?? null, stamp: s?.stamp_url ?? null,
});
const formOf = (o: Office): OfficeForm => ({
  line_ku: o.line_ku, line_en: o.line_en, address_ku: o.address_ku, address_en: o.address_en, phone: o.phone, email: o.email, website: o.website,
  manager: person(o.manager), acting: person(o.acting), hasActing: !!o.acting,
});
const filled = (p: Person) => p.name.trim() !== '' && p.title.trim() !== '';

/** The office's name in the app's language. */
export function useOfficeName() {
  const { lang } = useI18n();
  const l = useLetterText();
  return (o: Office | null | undefined) => (!o ? '' : o.key === 'head' ? l('ltHeadOffice') : lang === 'en' ? o.name_en || o.name_ku : o.name_ku);
}

/**
 * One office's letterhead and the people who sign its letters, with a live
 * letter beside it. The head office (Settings › Letters) and every branch
 * (Admin › Lists › Branches) use it.
 */
function OfficeEditor({ office, onSaved }: { office: Office; onSaved?: () => void }) {
  const l = useLetterText();
  const { t, lang } = useI18n();
  const { can } = useAuth();
  const toast = useToast();
  const queryClient = useQueryClient();
  const [f, setF] = useState<OfficeForm>(() => formOf(office));
  const [busy, setBusy] = useState(false);
  const [preview, setPreview] = useState<'ku' | 'en'>(lang === 'en' ? 'en' : 'ku');
  useEffect(() => setF(formOf(office)), [office]);
  const head = office.key === 'head';
  const mayEdit = can('letters.templates');
  const set = (c: Partial<OfficeForm>) => setF((o) => ({ ...o, ...c }));
  const setPerson = (role: 'manager' | 'acting', c: Partial<Person>) => setF((o) => ({ ...o, [role]: { ...o[role], ...c } }));

  const saved = formOf(office);
  const dirty = JSON.stringify(f) !== JSON.stringify(saved);
  const managerOk = !f.manager.name.trim() && !f.manager.title.trim() ? true : filled(f.manager);
  const actingOk = !f.hasActing || filled(f.acting);

  const payloadOf = (role: 'manager' | 'acting', now: Person, before: Person, on: boolean) => {
    if (!on || !filled(now)) return null;
    const p: Record<string, unknown> = { name: now.name, title: now.title, name_en: now.name_en || null, title_en: now.title_en || null };
    // Images go only when they changed (they are large).
    if (now.signature !== before.signature || !(role === 'manager' ? office.manager : office.acting)) p.signature = now.signature;
    if (now.stamp !== before.stamp || !(role === 'manager' ? office.manager : office.acting)) p.stamp = now.stamp;
    return p;
  };
  const save = async () => {
    setBusy(true);
    try {
      await api.put<Single<Office>>(`/letter-offices/${office.key}`, {
        line_ku: f.line_ku, line_en: f.line_en, address_ku: f.address_ku, address_en: f.address_en, phone: f.phone, email: f.email,
        ...(head ? { website: f.website } : {}),
        manager: payloadOf('manager', f.manager, saved.manager, true),
        acting: payloadOf('acting', f.acting, saved.acting, f.hasActing),
      });
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['letter-offices'] }),
        queryClient.invalidateQueries({ queryKey: ['letter-signers'] }),
        queryClient.invalidateQueries({ queryKey: ['letter-numbering'] }),
      ]);
      toast(l('ltOfficeSaved'));
      onSaved?.();
    } catch (e) { toast(errorOf(e, t('error')), 'bad'); } finally { setBusy(false); }
  };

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

  const personBox = (role: 'manager' | 'acting') => {
    const p = f[role];
    return (
      <div className="of-person">
        <div className="grid-2">
          <TextField label={l('ltNameKu')} value={p.name} onValue={(v) => setPerson(role, { name: v })} disabled={!mayEdit} />
          <TextField label={l('ltSignerTitle')} value={p.title} onValue={(v) => setPerson(role, { title: v })} disabled={!mayEdit}
            placeholder={role === 'acting' ? (head ? 'بەڕێوەبەری یەکێتی بە وەکالەت' : 'بەڕێوەبەری لق بە وەکالەت') : head ? 'بەڕێوەبەری یەکێتی ئەندازیارانی کوردستان' : 'بەڕێوەبەری لق'} />
          <TextField label={l('ltNameEn')} ltr value={p.name_en} onValue={(v) => setPerson(role, { name_en: v })} disabled={!mayEdit} />
          <TextField label={l('ltTitleEn')} ltr value={p.title_en} onValue={(v) => setPerson(role, { title_en: v })} disabled={!mayEdit} />
        </div>
        <div className="grid-2">
          <ImagePick label={l('ltSignature')} value={p.signature} onValue={(v) => setPerson(role, { signature: v })} />
          <ImagePick label={l('ltStamp')} value={p.stamp} onValue={(v) => setPerson(role, { stamp: v })} />
        </div>
      </div>
    );
  };

  return (
    <div className="of-editor">
      <div className="of-form">
        <div className="lt-form-title"><Icon name="stamp" size={16} />{head ? l('ltKeuManager') : l('ltBranchManager')}</div>
        <span className="muted small">{l('ltManagerHint')}</span>
        {personBox('manager')}
        <Checkbox label={l('ltHasActing')} checked={f.hasActing} onValue={(v) => set({ hasActing: v })} disabled={!mayEdit} />
        {f.hasActing && <><span className="muted small">{l('ltActingHint')}</span>{personBox('acting')}</>}

        <div className="lt-form-title"><Icon name="letter" size={16} />{l('ltLetterhead')}</div>
        <div className="grid-2">
          <TextField label={l('ltLineKu')} value={f.line_ku} onValue={(v) => set({ line_ku: v })} disabled={!mayEdit} />
          <TextField label={l('ltLineEn')} ltr value={f.line_en} onValue={(v) => set({ line_en: v })} disabled={!mayEdit} />
          <TextField label={l('ltAddressKu')} value={f.address_ku} onValue={(v) => set({ address_ku: v })} disabled={!mayEdit} />
          <TextField label={l('ltAddressEn')} ltr value={f.address_en} onValue={(v) => set({ address_en: v })} disabled={!mayEdit} />
          <TextField label={l('ltPhone')} ltr value={f.phone} onValue={(v) => set({ phone: v })} disabled={!mayEdit} />
          <TextField label={l('ltEmail')} ltr value={f.email} onValue={(v) => set({ email: v })} disabled={!mayEdit} />
          {head && <TextField label={l('ltWebsite')} ltr value={f.website} onValue={(v) => set({ website: v })} disabled={!mayEdit} />}
        </div>
        {mayEdit && (
          <div className="row of-save">
            {dirty && <span className="muted small row" style={{ gap: 6 }}><Icon name="info" size={14} />{l('ltUnsaved')}</span>}
            <span className="grow" />
            <Button onClick={() => setF(saved)} disabled={!dirty}>{t('cancel')}</Button>
            <Button variant="primary" icon="save" busy={busy} disabled={!dirty || !managerOk || !actingOk} onClick={() => void save()}>{t('save')}</Button>
          </div>
        )}
      </div>
      <div className="of-preview">
        <div className="row" style={{ gap: 8 }}>
          <b className="small grow">{l('ltPreview')}</b>
          <div style={{ width: 150 }}><Segmented value={preview} onValue={setPreview} options={[{ value: 'ku', label: 'کوردی' }, { value: 'en', label: 'English' }]} /></div>
        </div>
        <LetterSheet data={sample} scale={0.4} />
      </div>
    </div>
  );
}

/** A branch's manager and letterhead (Admin › Lists › Branches, Settings › Letters › Branches). */
export function OfficeDialog({ officeKey, onClose }: { officeKey: string; onClose: () => void }) {
  const l = useLetterText();
  const { t } = useI18n();
  const offices = useOffices();
  const name = useOfficeName();
  const office = offices.data?.find((o) => o.key === officeKey) ?? null;
  return (
    <Dialog icon="stamp" title={office ? l('ltEditOfficeOf', { office: name(office) }) : l('ltEditOffice')} width={1060} closeOnOverlay={false} onClose={onClose}
      footer={<><span className="grow" /><Button onClick={onClose}>{t('close')}</Button></>}>
      {office ? <OfficeEditor office={office} /> : <Spinner />}
    </Dialog>
  );
}

/** Settings › Letters: the KEU Manager and head office letterhead, the branches, the footer and the paper. */
export function LettersSettings() {
  const l = useLetterText();
  const [tab, setTab] = useState<'head' | 'branches' | 'paper'>('head');
  const offices = useOffices();
  const head = offices.data?.find((o) => o.key === 'head');
  return (
    <div className="col" style={{ gap: 12 }}>
      <Segmented value={tab} onValue={setTab} options={[
        { value: 'head', label: l('ltKeuManager') }, { value: 'branches', label: l('ltBranches') }, { value: 'paper', label: l('ltPaper') },
      ]} />
      {tab === 'head' && (head ? <OfficeEditor office={head} /> : <Spinner />)}
      {tab === 'branches' && <BranchOffices />}
      {tab === 'paper' && <PaperSettings />}
    </div>
  );
}

function BranchOffices() {
  const l = useLetterText();
  const { number } = useI18n();
  const offices = useOffices().data ?? [];
  const name = useOfficeName();
  const [edit, setEdit] = useState<string | null>(null);
  return (
    <div className="col" style={{ gap: 10 }}>
      <span className="muted small">{l('ltBranchesHint')}</span>
      <div className="of-list">
        {offices.filter((o) => o.key !== 'head').map((o) => (
          <button key={o.key} type="button" className="of-row" onClick={() => setEdit(o.key)}>
            <Icon name="building" size={18} />
            <span className="col grow" style={{ gap: 2, textAlign: 'start' }}>
              <b>{name(o)}</b>
              <span className="muted small">{o.line_ku}{o.phone ? ` · ${o.phone}` : ''}</span>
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
      {edit && <OfficeDialog officeKey={edit} onClose={() => setEdit(null)} />}
    </div>
  );
}

type Paper = Pick<NumberingSettings, 'footer_ku' | 'footer_en' | 'show_qr' | 'preprinted' | 'top_space_mm' | 'print_images'>;

function PaperSettings() {
  const l = useLetterText();
  const { t } = useI18n();
  const { can } = useAuth();
  const toast = useToast();
  const queryClient = useQueryClient();
  const n = useNumbering().data;
  const keuManager = useOffices().data?.find((o) => o.key === 'head')?.manager ?? null;
  const [f, setF] = useState<Paper | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => { if (n) setF({ footer_ku: n.footer_ku, footer_en: n.footer_en, show_qr: n.show_qr, preprinted: n.preprinted, top_space_mm: n.top_space_mm, print_images: n.print_images }); }, [n]);
  if (!f || !n) return <Spinner />;
  const set = (c: Partial<Paper>) => setF({ ...f, ...c });
  const dirty = (Object.keys(f) as (keyof Paper)[]).some((k) => f[k] !== n[k]);
  const mayEdit = can('letters.templates');
  const save = async () => {
    setBusy(true);
    try {
      await api.put('/letter-settings', f);
      await queryClient.invalidateQueries({ queryKey: ['letter-numbering'] });
      toast(l('ltOfficeSaved'));
    } catch (e) { toast(errorOf(e, t('error')), 'bad'); } finally { setBusy(false); }
  };
  const sample: SheetData = {
    number: `${new Date().getFullYear()}/0154`, date: new Date().toISOString().slice(0, 10), recipient: 'بەڕێوەبەرایەتی گشتی شارەوانییەکانی سلێمانی', subject: 'پشتگیری',
    body: `<p>${l('ltSampleBody')}</p>`, copies_to: [], signer: keuManager, language: 'ku', status: 'issued', verify_code: 'K7Q4-M2XP', verify_url: null, valid_until: null, images: true,
  };
  return (
    <div className="of-editor">
      <div className="of-form">
        <div className="lt-form-title"><Icon name="list" size={16} />{l('ltFooter')}</div>
        <TextArea label={l('ltFooterKu')} rows={2} style={{ resize: 'none' }} value={f.footer_ku} onValue={(v) => set({ footer_ku: v })} disabled={!mayEdit} />
        <TextArea label={l('ltFooterEn')} rows={2} style={{ resize: 'none' }} dir="ltr" value={f.footer_en} onValue={(v) => set({ footer_en: v })} disabled={!mayEdit} />
        <span className="muted small">{l('ltFooterHint')}</span>
        <div className="lt-form-title"><Icon name="print" size={16} />{l('ltPaper')}</div>
        <Checkbox label={l('ltPrintSignature')} checked={f.print_images} onValue={(v) => set({ print_images: v })} disabled={!mayEdit} />
        <Checkbox label={l('ltShowQr')} checked={f.show_qr} onValue={(v) => set({ show_qr: v })} disabled={!mayEdit} />
        <Checkbox label={l('ltPreprinted')} checked={f.preprinted} onValue={(v) => set({ preprinted: v })} disabled={!mayEdit} />
        <span className="muted small">{l('ltPreprintedHint')}</span>
        {f.preprinted && <div style={{ width: 200 }}><TextField label={l('ltTopSpace')} ltr value={String(f.top_space_mm)} onValue={(v) => set({ top_space_mm: Math.min(120, Number(v.replace(/\D/g, '')) || 0) })} disabled={!mayEdit} /></div>}
        {mayEdit && (
          <div className="row" style={{ gap: 8 }}>
            <span className="grow" />
            <Button variant="primary" icon="save" busy={busy} disabled={!dirty} onClick={() => void save()}>{t('save')}</Button>
          </div>
        )}
      </div>
      <div className="of-preview">
        <b className="small">{l('ltPreview')}</b>
        <LetterSheet data={sample} scale={0.4} paper={f} />
      </div>
    </div>
  );
}
