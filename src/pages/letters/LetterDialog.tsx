import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { api, type Single } from '../../lib/api';
import { saveBinary } from '../../lib/files';
import { useAuth } from '../../lib/auth';
import { useI18n } from '../../lib/i18n';
import { useLookups } from '../../lib/lookups';
import type { Bureau, BureauRef, Engineer, EngineerRef, LookupType } from '../../lib/types';
import { Button, Checkbox, Chip, DateField, Segmented, SelectField, Spinner, TextArea, TextField } from '../../ui/controls';
import { Icon } from '../../ui/Icon';
import { Dialog, MessageBox, useHost, useToast } from '../../ui/popups';
import { windowDo } from '../../ui/popout';
import { BureauSearch, EngineerSearch } from '../../ui/SearchBoxes';
import { LetterSheet, type LetterPart, type SheetData, type SheetPick } from './LetterSheet';
import { PreviewPane, PreviewWindow } from './Preview';
import { useSettingsDialog } from '../SettingsDialog';
import { RichEditor } from './RichEditor';
import { CopiesEditor, LtSection } from './EditorParts';
import { errorOf, fillTemplate, officeKey, styleOf, useNumbering, useStyles, type LetterStyle, useOffices, useRecipients, useSigners, useTemplates, type Letter, type LetterCheck, type Office, type LetterLang, type LetterLayout, type LetterOwner } from './letters';
import { uploadOne } from '../documents/docs';
import { usePayments } from '../payments/PaymentDialog';
import { printPages, pdfOf } from '../reports/output';
import { useLetterText, type LtKey } from './text';

/* ---- Opening a letter from anywhere -------------------------------------- */

/**
 * What to do once an issued letter is open: print it, save its PDF, mark it
 * handed over or cancel it. 'archive' (just issued) keeps its PDF in the
 * person's documents.
 */
export type LetterAction = 'print' | 'pdf' | 'deliver' | 'cancel' | 'archive';

export type LetterTarget =
  | { id: number; action?: LetterAction }
  | { new: true; engineer?: EngineerRef & { id: number }; bureau?: BureauRef; templateId?: number; copyOf?: number };
type Opener = (target: LetterTarget) => void;
const LetterDialogContext = createContext<Opener>(() => {});

/** `useLetterDialog()({ new: true, engineer })` starts a letter for that engineer; `({ id })` opens one. */
export function useLetterDialog() {
  return useContext(LetterDialogContext);
}

export function LetterDialogProvider({ children }: { children: ReactNode }) {
  const [target, setTarget] = useState<(LetterTarget & { n: number }) | null>(null);
  const open = useCallback<Opener>((t) => setTarget((old) => ({ ...t, n: (old?.n ?? 0) + 1 })), []);
  return (
    <LetterDialogContext.Provider value={open}>
      {children}
      {target && ('id' in target
        ? <LetterOpen key={target.n} id={target.id} action={target.action} onClose={() => setTarget(null)} onOpen={open} />
        : target.copyOf
          ? <LetterCopy key={target.n} id={target.copyOf} onClose={() => setTarget(null)} onOpen={open} />
          : <LetterEditor key={target.n} start={target} onClose={() => setTarget(null)} onOpen={open} />)}
    </LetterDialogContext.Provider>
  );
}

const useLetter = (id: number) => useQuery({ queryKey: ['letter', id], queryFn: () => api.get<Single<Letter>>(`/letters/${id}`).then((r) => r.data) });

function Loading({ onClose }: { onClose: () => void }) {
  const l = useLetterText();
  return <Dialog icon="letter" title={l('ltLetter')} width={360} onClose={onClose}><div className="empty"><Spinner /></div></Dialog>;
}

/** A draft opens in the editor; an issued letter opens read-only. */
function LetterOpen({ id, action, onClose, onOpen }: { id: number; action?: LetterAction; onClose: () => void; onOpen: Opener }) {
  const q = useLetter(id);
  if (!q.data) return <Loading onClose={onClose} />;
  if (q.data.status === 'draft') return <LetterEditor start={{ new: true }} seed={q.data} draftId={id} onClose={onClose} onOpen={onOpen} />;
  return <IssuedLetter id={id} action={action} onClose={onClose} onOpen={onOpen} />;
}

/** A new letter that starts as a copy of another (same person, text, recipient and copies). */
function LetterCopy({ id, onClose, onOpen }: { id: number; onClose: () => void; onOpen: Opener }) {
  const q = useLetter(id);
  if (!q.data) return <Loading onClose={onClose} />;
  return <LetterEditor start={{ new: true }} seed={q.data} onClose={onClose} onOpen={onOpen} />;
}

/* ---- Field values for a template ---------------------------------------- */

function useNames(lang: LetterLang) {
  const lookups = useLookups();
  return (type: LookupType, id: number | null | undefined) => {
    const e = lookups.list(type).find((x) => x.id === id);
    if (!e) return '';
    return lang === 'en' ? e.name_en || e.name_ku : e.name_ku;
  };
}

export function useFieldValues(owner: LetterOwner, engineerId: number | null, bureauId: number | null, lang: LetterLang, letter: { recipient: string; date: string; valid_until: string }) {
  const names = useNames(lang);
  const eng = useQuery({ queryKey: ['engineer', engineerId], enabled: owner === 'engineer' && !!engineerId, queryFn: () => api.get<Single<Engineer>>(`/engineers/${engineerId}`).then((r) => r.data) });
  const bur = useQuery({ queryKey: ['bureau', bureauId], enabled: owner === 'bureau' && !!bureauId, queryFn: () => api.get<Single<Bureau>>(`/bureaus/${bureauId}`).then((r) => r.data) });
  const e = owner === 'engineer' ? eng.data : undefined;
  const b = owner === 'bureau' ? bur.data : undefined;
  const ymd = (d: string | null | undefined) => (d ? d.slice(0, 10).replace(/-/g, '/') : '');
  const values: Record<string, string> = {
    'letter.recipient': letter.recipient,
    'letter.date': ymd(letter.date),
    'letter.valid_until': ymd(letter.valid_until),
  };
  if (e) Object.assign(values, {
    'engineer.name': e.full_name,
    'engineer.keu': String(e.keu_id),
    'engineer.rank': names('engineer-ranks', e.rank_id),
    'engineer.field': names('fields', e.field_id),
    'engineer.join_date': ymd(e.join_date_suly),
    'engineer.national_id': e.national_id ?? '',
    'engineer.branch': names('branches', e.branch_id),
    'engineer.university': names('universities', e.university_id),
    'engineer.graduation_year': e.graduation_year ? String(e.graduation_year) : '',
  });
  if (b) Object.assign(values, {
    'bureau.name': b.name,
    'bureau.keu': String(b.keu_id),
    'bureau.type': names('bureau-types', b.type_id),
    'bureau.fields': b.fields.map((f) => names('fields', f.field_id)).filter(Boolean).join(lang === 'en' ? ', ' : '، '),
    'bureau.owner': b.owner?.full_name ?? b.owner_name ?? '',
    'bureau.renewed_year': String(new Date().getFullYear()),
  });
  return { values, loading: eng.isFetching || bur.isFetching, engineer: e, bureau: b };
}

/* ---- Writing a letter --------------------------------------------------- */

type Form = {
  owner: LetterOwner;
  engineer: (EngineerRef & { id: number }) | null;
  bureau: BureauRef | null;
  person: string;
  template_id: string;
  /** '' = the template's style, else the default one. */
  style_id: string;
  recipient_id: string;
  recipient: string;
  subject: string;
  layout: LetterLayout;
  copies: string[];
  /** '' = the sending office's manager. */
  signer_id: string;
  valid_until: string;
  language: LetterLang;
  /** 'head' or a branch id. */
  office: string;
  ref_no: string;
  ref_date: string;
  attachments: string;
  urgent: boolean;
  confidential: boolean;
};

const today = () => new Date().toISOString().slice(0, 10);
const plusDays = (days: number) => new Date(Date.now() + days * 86400_000).toISOString().slice(0, 10);

const daysBetween = (a: string, b: string) => Math.round((Date.parse(b) - Date.parse(a)) / 86400_000);

function LetterEditor({ start, seed, draftId, onClose, onOpen }: {
  start: Extract<LetterTarget, { new: true }>;
  /** A draft to go on with, or a letter to copy. */
  seed?: Letter;
  draftId?: number;
  onClose: () => void; onOpen: Opener;
}) {
  const l = useLetterText();
  const { t, lang: uiLang, number } = useI18n();
  const { can, user } = useAuth();
  const toast = useToast();
  const queryClient = useQueryClient();
  const offices = useOffices().data ?? [];
  const templates = useTemplates().data ?? [];
  const recipients = useRecipients().data ?? [];
  const signers = useSigners().data ?? [];
  const numbering = useNumbering().data;
  const styles = useStyles().data ?? [];

  const [f, setF] = useState<Form>(() => (seed ? {
    owner: seed.owner_type,
    engineer: seed.engineer,
    bureau: seed.bureau,
    person: seed.owner_type === 'other' ? seed.person_name : '',
    template_id: seed.template_id ? String(seed.template_id) : '',
    style_id: seed.style_id ? String(seed.style_id) : '',
    recipient_id: seed.recipient_id ? String(seed.recipient_id) : seed.recipient ? 'other' : '',
    recipient: seed.recipient,
    subject: seed.subject,
    layout: seed.layout ?? 'letter',
    copies: seed.copies_to,
    signer_id: seed.signer_id ? String(seed.signer_id) : '',
    // A copy is valid for as long as the letter it copies was.
    valid_until: draftId ? seed.valid_until ?? '' : seed.valid_until ? plusDays(daysBetween(seed.date, seed.valid_until)) : '',
    language: seed.language,
    office: officeKey(seed.branch_id),
    ref_no: draftId ? seed.ref_no ?? '' : '',
    ref_date: draftId ? seed.ref_date ?? '' : '',
    attachments: seed.attachments ? String(seed.attachments) : '',
    urgent: seed.urgent,
    confidential: seed.confidential,
  } : {
    owner: start.bureau ? 'bureau' : 'engineer',
    engineer: start.engineer ?? null,
    bureau: start.bureau ?? null,
    person: '',
    template_id: start.templateId ? String(start.templateId) : '',
    style_id: '',
    recipient_id: '',
    recipient: '',
    subject: '',
    layout: 'letter',
    copies: [],
    signer_id: '',
    valid_until: '',
    language: 'ku',
    office: officeKey(user?.branch_id),
    ref_no: '',
    ref_date: '',
    attachments: '',
    urgent: false,
    confidential: false,
  }));
  const set = (changes: Partial<Form>) => setF((old) => ({ ...old, ...changes }));
  const template = templates.find((x) => String(x.id) === f.template_id) ?? null;

  // The first template that fits, and the default signer, once they load.
  useEffect(() => {
    if (!seed && !f.template_id && templates.length) {
      const first = templates.find((x) => x.active && (x.applies_to === f.owner || x.applies_to === 'any'));
      if (first) chooseTemplate(String(first.id));
    }
  }, [templates.length]); // eslint-disable-line react-hooks/exhaustive-deps

  // The recipient's name in the letter's language (also once the list loads).
  useEffect(() => {
    if (!f.recipient_id || f.recipient_id === 'other') return;
    const r = recipients.find((x) => String(x.id) === f.recipient_id);
    if (r) set({ recipient: f.language === 'en' ? r.name_en || r.name : r.name });
  }, [recipients.length, f.recipient_id, f.language]); // eslint-disable-line react-hooks/exhaustive-deps

  // A draft or a copy keeps its own text (Reset text brings back the template's).
  const [bodyHtml, setBodyHtml] = useState(seed?.body ?? '');
  const [edited, setEdited] = useState(!!seed);
  const [version, setVersion] = useState(seed ? 1 : 0);

  const { values, loading } = useFieldValues(f.owner, f.engineer?.id ?? null, f.bureau?.id ?? null, f.language, { recipient: f.recipient, date: today(), valid_until: f.valid_until });
  const filled = useMemo(() => (template ? fillTemplate(template.body, values, uiLang) : ''), [template, values, uiLang]);
  // Until the text is changed by hand it follows the template and the person picked.
  useEffect(() => {
    if (!edited) { setBodyHtml(filled); setVersion((v) => v + 1); }
  }, [filled]); // eslint-disable-line react-hooks/exhaustive-deps

  function chooseTemplate(id: string) {
    const tp = templates.find((x) => String(x.id) === id);
    const changes: Partial<Form> = { template_id: id };
    if (tp) {
      changes.subject = tp.subject;
      changes.layout = tp.layout ?? 'letter';
      changes.language = tp.language;
      changes.valid_until = tp.valid_days ? plusDays(tp.valid_days) : '';
      if (tp.recipient_id) {
        const r = recipients.find((x) => x.id === tp.recipient_id);
        changes.recipient_id = String(tp.recipient_id);
        changes.recipient = r ? r.name : '';
      }
    }
    set(changes);
    setEdited(false);
  }

  const checks = useQuery({
    queryKey: ['letter-checks', f.owner, f.engineer?.id, f.bureau?.id, f.template_id, f.recipient_id],
    enabled: (f.owner === 'engineer' && !!f.engineer) || (f.owner === 'bureau' && !!f.bureau),
    queryFn: () => api.get<Single<LetterCheck[]>>('/letters/checks', { engineer_id: f.owner === 'engineer' ? f.engineer?.id : undefined, bureau_id: f.owner === 'bureau' ? f.bureau?.id : undefined, template_id: f.template_id, recipient_id: f.recipient_id }).then((r) => r.data),
  });
  const warnings = checks.data ?? [];

  const office = offices.find((o) => o.key === f.office) ?? offices[0] ?? null;
  const headOffice = offices.find((o) => o.key === 'head') ?? null;
  // Nobody chosen: the office's manager, else its acting manager, else the KEU Manager (as the server does on issue).
  const autoSigner = office?.manager ?? office?.acting ?? headOffice?.manager ?? null;
  const signer = f.signer_id ? signers.find((s) => String(s.id) === f.signer_id) ?? null : autoSigner;
  const officeName = (o: Office | null) => (o ? (uiLang === 'en' ? (o.key === 'head' ? 'Head office' : o.name_en || o.name_ku) : (o.key === 'head' ? l('ltHeadOffice') : o.name_ku)) : '');
  const styleName = (s: LetterStyle | null) => (s ? (uiLang === 'en' ? s.name_en || s.name : s.name) : '');
  const tplStyle = templates.find((x) => String(x.id) === f.template_id)?.style_id ?? null;
  const style = styleOf(styles, f.style_id ? Number(f.style_id) : tplStyle);
  const sheet: SheetData = {
    style_id: style?.id ?? null,
    number: null, date: today(), recipient: f.recipient, subject: f.subject, layout: f.layout, body: bodyHtml, copies_to: f.copies,
    signer, language: f.language, status: 'draft', verify_code: null, verify_url: null, valid_until: f.valid_until || null, images: numbering?.print_images ?? true,
    head: office, ref_no: f.ref_no, ref_date: f.ref_date || null, attachments: Number(f.attachments) || 0, urgent: f.urgent, confidential: f.confidential,
  };

  const personOk = f.owner === 'engineer' ? !!f.engineer : f.owner === 'bureau' ? !!f.bureau : f.person.trim() !== '';
  const titleOnly = f.layout === 'title';
  const ready = personOk && (titleOnly || f.recipient.trim() !== '') && f.subject.trim() !== '' && bodyHtml.replace(/<[^>]+>/g, '').trim() !== '';
  const [confirm, setConfirm] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [busy, setBusy] = useState<'draft' | 'issue' | null>(null);
  const canIssue = can('letters.issue') || (!!numbering && !numbering.require_approval && can('letters.create'));
  const [replyTo, setReplyTo] = useState(() => !!f.ref_no);

  const payload = () => ({
    owner_type: f.owner,
    engineer_id: f.owner === 'engineer' ? f.engineer?.id : null,
    bureau_id: f.owner === 'bureau' ? f.bureau?.id : null,
    person_name: f.owner === 'other' ? f.person : null,
    template_id: f.template_id ? Number(f.template_id) : null,
    style_id: f.style_id ? Number(f.style_id) : null,
    recipient_id: f.recipient_id && !titleOnly ? Number(f.recipient_id) : null,
    recipient: titleOnly ? '' : f.recipient, subject: f.subject, layout: f.layout, body: bodyHtml, copies_to: f.copies,
    signer_id: f.signer_id ? Number(f.signer_id) : null, valid_until: f.valid_until || null, language: f.language,
    branch_id: f.office === 'head' ? null : Number(f.office),
    ref_no: f.ref_no.trim() || null, ref_date: f.ref_no.trim() && f.ref_date ? f.ref_date : null,
    attachments: Number(f.attachments) || 0, urgent: f.urgent, confidential: f.confidential,
  });
  const save = async (issue: boolean) => {
    setBusy(issue ? 'issue' : 'draft');
    try {
      const draft = draftId
        ? (await api.put<Single<Letter>>(`/letters/${draftId}`, payload())).data
        : (await api.post<Single<Letter>>('/letters', payload())).data;
      if (!issue) {
        toast(l('ltDraftSaved'));
        await queryClient.invalidateQueries({ queryKey: ['letters'] });
        onClose();
        return;
      }
      const done = (await api.post<Single<Letter>>(`/letters/${draft.id}/issue`, {})).data;
      toast(l('ltIssuedToast', { number: done.number ?? '' }));
      await queryClient.invalidateQueries({ queryKey: ['letters'] });
      queryClient.setQueryData(['letter', done.id], done);
      // The issued letter opens and keeps its PDF in the person's documents.
      onOpen({ id: done.id, action: 'archive' });
    } catch (e) {
      toast(errorOf(e, t('error')), 'bad');
      if (draftId) void queryClient.invalidateQueries({ queryKey: ['letters'] });
    } finally {
      setBusy(null);
    }
  };
  const removeDraft = async () => {
    try {
      await api.delete(`/letters/${draftId}`);
      await queryClient.invalidateQueries({ queryKey: ['letters'] });
      onClose();
    } catch (e) {
      toast(errorOf(e, t('error')), 'bad');
    }
  };

  // Click a part of the letter in a preview: open its sidebar section and put the cursor in its field.
  const host = useHost();
  const openSettings = useSettingsDialog();
  const [part, setPart] = useState<LetterPart | null>(null);
  const [detached, setDetached] = useState(false);
  const [reveal, setReveal] = useState<Record<string, { n: number; focus?: string } | null>>({});
  const bump = (section: string, focus?: string) => setReveal((r) => ({ ...r, [section]: { n: (r[section]?.n ?? 0) + 1, focus } }));
  const pickPart = (p: LetterPart) => {
    setPart(p);
    if (host.popped) windowDo(host.label, 'focus');
    if (p === 'to') bump('letter', 'lt-f-to');
    else if (p === 'subject') bump('letter', 'lt-f-subject');
    else if (p === 'ref') bump('more', 'lt-f-ref');
    else if (p === 'meta') { bump('more'); toast(l('ltNumberOnIssue')); }
    else if (p === 'sign') bump('sign');
    else if (p === 'copies') bump('copies');
    else if (p === 'body') {
      const ed = host.doc.querySelector<HTMLElement>('.lt-text [contenteditable]');
      if (ed) { ed.focus(); const sel = host.win.getSelection(); sel?.selectAllChildren(ed); sel?.collapseToEnd(); }
    } else if (p === 'head' || p === 'foot') {
      // The letterhead and footer belong to the office, not to this letter.
      openSettings(f.office === 'head' ? 'lt-styles' : 'keu-branches');
    }
  };
  const partLabel = (p: LetterPart) => l(({ head: 'ltPartHead', meta: 'ltPartMeta', to: 'ltRecipient', ref: 'ltRefNo', subject: titleOnly ? 'ltTitle' : 'ltSubject', body: 'ltBody', sign: 'ltSecSigning', copies: 'ltCopiesTo', foot: 'ltPartFoot' } as const)[p]);
  const sheetPick: SheetPick = { active: part, onPick: pickPart, label: partLabel };

  const ownerTemplates = templates.filter((x) => x.active && (x.applies_to === 'any' || x.applies_to === f.owner));
  const recipientOther = f.recipient_id === 'other';
  const personName = f.owner === 'engineer' ? f.engineer?.full_name : f.owner === 'bureau' ? f.bureau?.name : f.person.trim();
  const copySuggestions = [
    f.owner === 'bureau' ? l('ltBureauFile') : l('ltEngineerFile'), l('ltOutgoingReg'),
    ...recipients.filter((r) => r.active).map((r) => (f.language === 'en' ? r.name_en || r.name : r.name)),
  ];
  const ymdShort = (d: string) => d.replace(/-/g, '/');
  const moreSummary = [
    f.valid_until && l('ltValidShort', { date: ymdShort(f.valid_until) }),
    f.ref_no.trim() && `${l('ltRefNo')} ${f.ref_no.trim()}`,
    Number(f.attachments) > 0 && l('ltAttachShort', { n: number(Number(f.attachments)) }),
    f.urgent && l('ltUrgent'),
    f.confidential && l('ltConfidential'),
  ].filter(Boolean).join(' · ');

  return (
    <Dialog large bare icon="letter" title={draftId ? `${l('ltLetter')} · ${l('ltDraft')}` : l('ltNew')} subtitle={personOk ? personName : undefined}
      onClose={onClose}
      footer={<>
        <span className="row" style={{ gap: 8 }}>
          <Chip tone="mute">{l('ltDraft')}</Chip>
          <span className="muted small">{l('ltDraftNumber')}: <b className="ltr">{numbering?.next ?? '…'}</b></span>
        </span>
        <span className="grow" />
        {draftId && <Button icon="trash" variant="danger" onClick={() => setDeleting(true)}>{l('ltDeleteDraft')}</Button>}
        <Button onClick={onClose}>{t('cancel')}</Button>
        <Button icon="save" onClick={() => void save(false)} busy={busy === 'draft'} disabled={!ready}>{l('ltSaveDraft')}</Button>
        <Button variant="primary" icon="stamp" onClick={() => setConfirm(true)} busy={busy === 'issue'} disabled={!ready || !canIssue}>{l('ltIssueLetter')}</Button>
      </>}>
      <div className="lt-editor">
        <div className="lt-form" onFocusCapture={(e) => setPart(((e.target as HTMLElement).closest('[data-part]') as HTMLElement | null)?.dataset.part as LetterPart ?? null)}>
          <LtSection id="for" icon="user" reveal={reveal.for} title={l('ltForWho')} defaultOpen alert={warnings.length > 0 || !personOk}
            summary={personName || <span className="c-red">{l('ltNotChosen')}</span>}>
            <Segmented value={f.owner} onValue={(v) => { set({ owner: v, template_id: '' }); setEdited(false); }} options={[
              { value: 'engineer', label: l('ltEngineer') }, { value: 'bureau', label: l('ltBureau') }, { value: 'other', label: l('ltOther') },
            ]} />
            {f.owner === 'engineer' && <EngineerSearch label={l('ltEngineer')} required value={f.engineer?.id ?? null} shown={f.engineer} onValue={(id, e) => set({ engineer: id && e ? { ...e, id } : null })} />}
            {f.owner === 'bureau' && <BureauSearch label={l('ltBureau')} required value={f.bureau?.id ?? null} shown={f.bureau} onValue={(_, b) => set({ bureau: b })} />}
            {f.owner === 'other' && <TextField label={l('ltPersonName')} required value={f.person} onValue={(v) => set({ person: v })} />}
            {warnings.length > 0 && (
              <div className="lt-warn">
                {warnings.map((w, i) => <div key={i} className="row" style={{ gap: 8, alignItems: 'flex-start' }}><Icon name="alert" size={15} /><span>{checkText(w, l, number)}</span></div>)}
              </div>
            )}
          </LtSection>

          <LtSection id="letter" icon="letter" part="subject" reveal={reveal.letter} title={l('ltLetter')} defaultOpen alert={(!titleOnly && !f.recipient.trim()) || !f.subject.trim()}
            summary={f.subject || f.recipient || <span className="c-red">{l('ltNotChosen')}</span>}>
            <SelectField label={l('ltTemplate')} value={f.template_id} onValue={chooseTemplate} placeholder={l('ltNoTemplate')}
              options={ownerTemplates.map((x) => ({ value: String(x.id), label: uiLang === 'en' ? x.name_en || x.name : x.name }))} />
            {template?.description && <div className="lt-tpl-note"><Icon name="info" size={14} /><span>{template.description}</span></div>}
            <div className="field">
              <label>{l('ltLayout')}</label>
              <Segmented value={f.layout} onValue={(v) => set({ layout: v })} options={[{ value: 'letter', label: l('ltLayoutLetter') }, { value: 'title', label: l('ltLayoutTitle') }]} />
            </div>
            {!titleOnly && <div className="lt-f lt-f-to" data-part="to">
              <SelectField label={l('ltRecipient')} required value={f.recipient_id} placeholder="—"
                onValue={(v) => { const r = recipients.find((x) => String(x.id) === v); set({ recipient_id: v, recipient: r ? (f.language === 'en' ? r.name_en || r.name : r.name) : '' }); }}
                options={[...recipients.filter((r) => r.active).map((r) => ({ value: String(r.id), label: uiLang === 'en' ? r.name_en || r.name : r.name })), { value: 'other', label: l('ltOtherRecipient') }]} />
              {recipientOther && <TextField label={l('ltRecipient')} value={f.recipient} onValue={(v) => set({ recipient: v })} placeholder={l('ltRecipientPh')} />}
            </div>}
            <div className="lt-f lt-f-subject" data-part="subject">
            {titleOnly
              ? <TextField label={l('ltTitle')} required value={f.subject} onValue={(v) => set({ subject: v })} placeholder={l('ltTitlePh')} />
              : <TextField label={l('ltSubject')} required value={f.subject} onValue={(v) => set({ subject: v })} />}
            </div>
            <div className="field">
              <label>{l('ltLanguage')}</label>
              <Segmented value={f.language} onValue={(v) => set({ language: v })} options={[{ value: 'ku', label: l('ltKurdish') }, { value: 'en', label: l('ltEnglish') }, { value: 'ar', label: l('ltArabic') }]} />
            </div>
            {template?.fee && Number(template.fee) > 0 && (
              <div className="lt-fee"><Icon name="money" size={15} /><span className="grow">{l('ltFee')}</span><b className="ltr">{number(Number(template.fee))} IQD</b></div>
            )}
          </LtSection>

          <LtSection id="sign" icon="stamp" part="sign" reveal={reveal.sign} title={l('ltSecSigning')} alert={!signer}
            summary={signer ? `${uiLang === 'en' ? signer.name_en || signer.name : signer.name} · ${officeName(office)}` : <span className="c-red">{l('ltNoSigner')}</span>}>
            <SelectField label={l('ltSentFrom')} value={f.office} onValue={(v) => set({ office: v, signer_id: '' })}
              options={offices.map((o) => ({ value: o.key, label: officeName(o) }))} />
            {signer ? (
              <div className="lt-signer-card">
                <span className="lt-avatar">{signer.name.trim().charAt(0)}</span>
                <span className="col grow" style={{ gap: 2, minWidth: 0 }}>
                  <b>{uiLang === 'en' ? signer.name_en || signer.name : signer.name}</b>
                  <span className="muted small">{uiLang === 'en' ? signer.title_en || signer.title : signer.title}</span>
                  <span className="lt-signer-tags">
                    {!f.signer_id && <span className="chip info">{l('ltAutoBadge')}</span>}
                    {signer.signature_url && <span className="chip ok"><Icon name="check" size={11} />{l('ltHasSignature')}</span>}
                    {signer.stamp_url && <span className="chip ok"><Icon name="check" size={11} />{l('ltHasStamp')}</span>}
                    {!signer.signature_url && !signer.stamp_url && <span className="chip mute">{l('ltNoImages')}</span>}
                  </span>
                </span>
              </div>
            ) : <div className="lt-warn"><div className="row" style={{ gap: 8 }}><Icon name="alert" size={15} /><span>{l('ltNoSignerHint')}</span></div></div>}
            <SelectField label={l('ltChangeSigner')} value={f.signer_id} onValue={(v) => set({ signer_id: v })} options={[
              { value: '', label: autoSigner ? l('ltAutoSigner', { name: autoSigner.name, office: officeName(office) }) : l('ltAutoSignerNone', { office: officeName(office) }) },
              ...signers.filter((s) => s.id !== autoSigner?.id).map((s) => ({ value: String(s.id), label: `${s.name} · ${s.title}` })),
            ]} />
          </LtSection>

          <LtSection id="copies" icon="copy" part="copies" reveal={reveal.copies} title={l('ltCopiesTo')}
            summary={f.copies.length ? l('ltCopiesCount', { n: number(f.copies.length) }) : l('ltCopiesNone')}>
            <CopiesEditor value={f.copies} onValue={(v) => set({ copies: v })} suggestions={copySuggestions} />
          </LtSection>

          <LtSection id="style" icon="image" part="head" reveal={reveal.style} title={l('ltStyle')} summary={style ? (uiLang === 'en' ? style.name_en || style.name : style.name) : ''}>
            <SelectField label={l('ltStyle')} value={f.style_id} onValue={(v) => set({ style_id: v })}
              options={[
                { value: '', label: tplStyle ? `${l('ltStyleOfTemplate')} (${styleName(styleOf(styles, tplStyle))})` : l('ltStyleUseDefault').replace('{name}', styleName(styleOf(styles, null))) },
                ...styles.filter((s) => s.active).map((s) => ({ value: String(s.id), label: styleName(s) })),
              ]} />
            <span className="muted small">{l('ltStyleIssuedNote')}</span>
          </LtSection>

          <LtSection id="more" icon="list" part="meta" reveal={reveal.more} title={l('ltSecMore')} summary={moreSummary || l('ltNothingExtra')}>
            <DateField label={l('ltValidUntil')} value={f.valid_until} onValue={(v) => set({ valid_until: v })} />
            <div className="lt-f lt-f-replyto" data-part="ref"><Checkbox label={l('ltReplyTo')} checked={replyTo} onValue={(v) => { setReplyTo(v); if (!v) set({ ref_no: '', ref_date: '' }); }} /></div>
            {replyTo && (
              <div className="lt-sub lt-f-ref" data-part="ref">
                <TextField label={l('ltRefNo')} ltr value={f.ref_no} onValue={(v) => set({ ref_no: v })} />
                <DateField label={l('ltRefDate')} value={f.ref_date} onValue={(v) => set({ ref_date: v })} disabled={!f.ref_no.trim()} />
              </div>
            )}
            <div className="field">
              <label>{l('ltAttachments')}</label>
              <div className="lt-stepper">
                <button type="button" aria-label="-" disabled={!Number(f.attachments)} onClick={() => set({ attachments: String(Math.max(0, (Number(f.attachments) || 0) - 1)) })}>−</button>
                <input className="input ltr" value={f.attachments} placeholder="0" onChange={(e) => set({ attachments: e.target.value.replace(/\D/g, '').slice(0, 2) })} />
                <button type="button" aria-label="+" onClick={() => set({ attachments: String(Math.min(99, (Number(f.attachments) || 0) + 1)) })}>+</button>
              </div>
            </div>
            <div className="field">
              <label>{l('ltMarks')}</label>
              <div className="col" style={{ gap: 6 }}>
                <Checkbox label={l('ltUrgent')} checked={f.urgent} onValue={(v) => set({ urgent: v })} />
                <Checkbox label={l('ltConfidential')} checked={f.confidential} onValue={(v) => set({ confidential: v })} />
              </div>
            </div>
          </LtSection>
        </div>

        <div className="lt-text" onFocusCapture={() => setPart('body')}>
          <div className="lt-text-head">
            <b>{l('ltBody')}</b>
            {loading && <Spinner size={14} />}
            <span className="grow" />
            {template && <span className="muted small">{edited ? '' : l('ltFromTemplate')}</span>}
            {template && edited && <Button size="sm" icon="undo" onClick={() => { setEdited(false); setBodyHtml(filled); setVersion((v) => v + 1); }}>{l('ltResetText')}</Button>}
          </div>
          <RichEditor value={bodyHtml} version={version} dir={f.language === 'en' ? 'ltr' : 'rtl'} onValue={(h) => { setBodyHtml(h); setEdited(true); }} minHeight={420} />
        </div>

        <PreviewPane data={sheet} pick={sheetPick} onDetach={() => setDetached(true)} detached={detached} />
        {detached && <PreviewWindow title={personOk && personName ? `${l('ltPreview')} · ${personName}` : l('ltPreview')} data={sheet} pick={sheetPick} onClose={() => setDetached(false)} />}
      </div>

      {confirm && (
        <MessageBox kind={warnings.length ? 'warning' : 'question'} title={l('ltIssueLetter')} width={500} onClose={() => setConfirm(false)}
          buttons={[
            { label: warnings.length ? l('ltIssueAnyway') : l('ltRbIssue'), primary: true, onClick: () => { setConfirm(false); void save(true); } },
            { label: t('cancel'), onClick: () => setConfirm(false), focus: true },
          ]}>
          <p>{l('ltNumberNext')}: <b className="ltr">{numbering?.next}</b></p>
          <p className="muted small">{l('ltIssueHint')}</p>
          {warnings.length > 0 ? (
            <div className="lt-warn" style={{ marginTop: 10 }}>
              {warnings.map((w, i) => <div key={i} className="row" style={{ gap: 8, alignItems: 'flex-start' }}><Icon name="alert" size={15} /><span>{checkText(w, l, number)}</span></div>)}
              <div className="muted small">{l('ltWarnOnly')}</div>
            </div>
          ) : <p className="c-green row" style={{ gap: 6 }}><Icon name="check" size={15} />{l('ltChecksOk')}</p>}
          {f.owner !== 'other' && <p className="muted small">{l('ltSavedToDocs', { name: f.owner === 'engineer' ? f.engineer?.full_name ?? '' : f.bureau?.name ?? '' })}</p>}
        </MessageBox>
      )}
      {deleting && (
        <MessageBox kind="warning" title={l('ltDeleteDraft')} width={420} onClose={() => setDeleting(false)}
          buttons={[{ label: l('ltDeleteDraft'), primary: true, onClick: () => { setDeleting(false); void removeDraft(); } }, { label: t('cancel'), onClick: () => setDeleting(false), focus: true }]}>
          <p>{l('ltDeleteDraftQ')}</p>
          <p className="muted small">{f.subject}</p>
        </MessageBox>
      )}
    </Dialog>
  );
}

export function checkText(w: LetterCheck, l: (k: LtKey, v?: Record<string, string | number>) => string, number: (v: number) => string) {
  switch (w.code) {
    case 'owes_fees': return Number(w.amount) > 0
      ? l('ltOwesFees', { years: w.years.join('، '), amount: `${number(Number(w.amount))} IQD` })
      : l('ltOwesFeesYears', { years: w.years.join('، ') });
    case 'not_renewed': return l('ltNotRenewed', { year: w.year });
    case 'renewal_partly': return l('ltRenewalPartly', { year: w.year, amount: `${number(Number(w.remaining))} ${w.currency}` });
    case 'same_letter': return l('ltSameLetter', { date: w.date.slice(0, 10).replace(/-/g, '/'), number: w.number });
    case 'suspended': return l('ltSuspended');
    case 'deceased': return l('ltDeceased');
  }
}

/* ---- An issued letter ---------------------------------------------------- */

export function statusChip(s: Letter['status'], l: (k: LtKey) => string) {
  const map: Record<Letter['status'], [LtKey, 'mute' | 'info' | 'ok' | 'bad']> = { draft: ['ltDraft', 'mute'], issued: ['ltIssued', 'info'], delivered: ['ltDelivered', 'ok'], cancelled: ['ltCancelled', 'bad'] };
  const [k, tone] = map[s];
  return <Chip tone={tone}>{l(k)}</Chip>;
}

export function sheetOf(x: Letter, images = true): SheetData {
  return {
    number: x.number, date: x.date, recipient: x.recipient, subject: x.subject, layout: x.layout, body: x.body, copies_to: x.copies_to, signer: x.signer,
    language: x.language, status: x.status, verify_code: x.verify_code, verify_url: x.verify_url, valid_until: x.valid_until, images,
    head: x.head, ref_no: x.ref_no, ref_date: x.ref_date, attachments: x.attachments, urgent: x.urgent, confidential: x.confidential,
    style_id: x.style_id ?? null, style: x.style ?? null,
  };
}

/** Print: the sheet at full size on A4, nothing else. */
const PRINT_CSS = `.lt-print-holder { position: static !important; } .lt-sheet-wrap { width: 794px !important; height: 1122px !important; overflow: hidden; }
.lt-sheet { position: relative !important; transform: none !important; box-shadow: none !important; } @page { size: A4 portrait; margin: 0; }`;

const fileName = (x: Letter) => `${(x.number ?? 'letter').replace(/[\\/:*?"<>|]+/g, '-')}`;

function IssuedLetter({ id, action, onClose, onOpen }: { id: number; action?: LetterAction; onClose: () => void; onOpen: Opener }) {
  const l = useLetterText();
  const { t, number, lang: uiLang } = useI18n();
  const { can } = useAuth();
  const toast = useToast();
  const payments = usePayments();
  const queryClient = useQueryClient();
  const q = useLetter(id);
  const numbering = useNumbering().data;
  const [cancelling, setCancelling] = useState(action === 'cancel');
  const [reason, setReason] = useState('');
  const [delivering, setDelivering] = useState(action === 'deliver');
  const [receivedBy, setReceivedBy] = useState('');
  const [scan, setScan] = useState<File | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const scanInput = useRef<HTMLInputElement>(null);
  const holder = useRef<HTMLDivElement>(null);
  const x = q.data;
  const images = numbering?.print_images ?? true;
  const owner = x && x.owner_type !== 'other' ? (x.owner_type === 'engineer' ? { owner: 'engineer' as const, id: x.engineer_id! } : { owner: 'bureau' as const, id: x.bureau_id! }) : null;

  const refresh = async () => {
    await queryClient.invalidateQueries({ queryKey: ['letters'] });
    await q.refetch();
  };
  const act = async (path: string, body: object) => {
    try {
      await api.post(`/letters/${id}/${path}`, body);
      await refresh();
    } catch (e) {
      toast(errorOf(e, t('error')), 'bad');
    }
  };

  // The sheet at full size (off screen) is what is printed and saved.
  const waitSheet = async () => {
    for (let i = 0; i < 100 && !holder.current?.querySelector('.lt-sheet'); i++) await new Promise((r) => setTimeout(r, 30));
    return holder.current!;
  };
  const makePdf = async (letter: Letter) => pdfOf(await waitSheet(), undefined, '.lt-sheet', `${l('ltLetter')} ${letter.number ?? ''}`);
  const print = async () => {
    setBusy('print');
    try { await printPages(await waitSheet(), { orientation: 'portrait', margins: 'normal' }, PRINT_CSS); } catch (e) { toast(errorOf(e, t('error')), 'bad'); } finally { setBusy(null); }
  };
  const savePdf = async (letter: Letter) => {
    setBusy('pdf');
    try { await saveBinary(`${fileName(letter)}.pdf`, 'PDF', 'pdf', await makePdf(letter)); } catch (e) { toast(errorOf(e, t('error')), 'bad'); } finally { setBusy(null); }
  };
  /** The letter's PDF goes into the engineer's or bureau's documents and is linked to the letter. */
  const archive = async (letter: Letter) => {
    if (!owner) return;
    setBusy('archive');
    try {
      const bytes = await makePdf(letter);
      const doc = await uploadOne(owner, { name: `${fileName(letter)}.pdf`, type: 'application/pdf', data: new Blob([bytes as BlobPart], { type: 'application/pdf' }) },
        { title: `${letter.subject} · ${letter.number ?? ''}`, category_id: null, note: letter.recipient, guess_type: true });
      await api.put(`/letters/${id}/document`, { document_id: doc.id });
      await refresh();
      toast(l('ltPdfSaved'));
    } catch {
      toast(l('ltPdfNotSaved'), 'bad');
    } finally {
      setBusy(null);
    }
  };
  const deliver = async () => {
    setBusy('deliver');
    try {
      let documentId: number | undefined;
      if (scan && owner && x) {
        const doc = await uploadOne(owner, { name: scan.name, type: scan.type, data: scan }, { title: `${l('ltScanFile')} · ${x.number ?? ''}`, category_id: null, note: x.recipient, guess_type: true });
        documentId = doc.id;
      }
      await api.post(`/letters/${id}/deliver`, { delivered_to: receivedBy.trim() || null, ...(documentId ? { document_id: documentId } : {}) });
      await refresh();
      if (documentId) toast(l('ltScanSaved'));
    } catch (e) {
      toast(errorOf(e, t('error')), 'bad');
    } finally {
      setBusy(null);
      setScan(null);
    }
  };
  const takeFee = () => {
    if (!x || !x.fee) return;
    payments.newPayment({
      engineer: x.engineer ? { id: x.engineer.id, ref: x.engineer } : undefined,
      bureau: x.bureau ?? undefined,
      systemKey: x.owner_type === 'bureau' ? 'letter_fee_bureau' : 'letter_fee_engineer',
      amount: Number(x.fee),
      note: `${l('ltLetter')} ${x.number ?? ''}`,
      onSaved: (p) => {
        void api.put(`/letters/${id}/fee`, { payment_id: p.id }).then(refresh).then(() => toast(l('ltFeeTaken'))).catch((e) => toast(errorOf(e, t('error')), 'bad'));
      },
    });
  };

  // Opened to print, to save the PDF, or just issued: do it once the letter is here.
  const done = useRef(false);
  useEffect(() => {
    if (!x || done.current || !numbering) return;
    done.current = true;
    if (action === 'print' && x.status !== 'cancelled') void print();
    if (action === 'pdf') void savePdf(x);
    if (action === 'archive' && !x.document_id) void archive(x);
  }, [x, numbering]); // eslint-disable-line react-hooks/exhaustive-deps

  const [detached, setDetached] = useState(false);
  const facts: [string, ReactNode][] = x ? [
    [l('ltNumberLong'), <b className="ltr">{x.number ?? '—'}</b>],
    [l('ltDate'), <span className="ltr">{x.date}</span>],
    [l('ltFor'), x.person_name],
    [l('ltTemplate'), x.template_name ?? l('ltNoTemplate')],
    ...(x.layout === 'title' ? [[l('ltTitle'), x.subject] as [string, ReactNode]] : [[l('ltRecipient'), x.recipient] as [string, ReactNode]]),
    [l('ltSentFrom'), x.branch_id ? (uiLang === 'en' ? x.head.line_en || x.head.line_ku : x.head.line_ku) : l('ltHeadOffice')],
    ...(x.ref_no ? [[l('ltRefNo'), <span className="ltr">{x.ref_no}{x.ref_date ? ` · ${x.ref_date}` : ''}</span>] as [string, ReactNode]] : []),
    [l('ltSigner'), x.signer ? `${x.signer.name} · ${x.signer.title}` : '—'],
    [l('ltValidUntil'), x.valid_until ? <span className="ltr">{x.valid_until}</span> : l('ltNoExpiry')],
    [l('ltCreatedBy'), x.created_by],
    [l('ltIssuedBy'), x.issued_by ? <>{x.issued_by} · <span className="ltr">{x.issued_at?.slice(0, 16).replace('T', ' ')}</span></> : '—'],
    [l('ltVerifyCode'), <span className="ltr mono">{x.verify_code ?? '—'}</span>],
    [l('ltFee'), x.fee ? (
      <span className="row" style={{ gap: 8, flexWrap: 'wrap' }}>
        <span className="ltr">{number(Number(x.fee))} IQD</span>
        {x.fee_paid
          ? <span className="c-green">{l('ltFeePaid')} ({l('ltReceipt')} <span className="ltr">{x.receipt_no}</span>)</span>
          : x.status !== 'cancelled' && owner && <Button size="sm" icon="money" onClick={takeFee} disabled={!can(x.owner_type === 'bureau' ? 'payments.bureaus.create' : 'payments.engineers.create')}>{l('ltTakeFee')}</Button>}
      </span>
    ) : l('ltNoFee')],
    ...(owner ? [[l('ltDocsLabel'), x.document_id
      ? <span className="c-green row" style={{ gap: 6 }}><Icon name="check" size={14} />{l('ltInDocs')}</span>
      : <span className="col" style={{ gap: 6, alignItems: 'flex-start' }}><span className="muted">{l('ltNotInDocs')}</span>{x.status !== 'cancelled' && <Button size="sm" icon="save" busy={busy === 'archive'} onClick={() => void archive(x)}>{l('ltSaveToDocs')}</Button>}</span>] as [string, ReactNode]] : []),
    ...(x.delivered_at ? [[l('ltDelivered'), <>{x.delivered_to} · <span className="ltr">{x.delivered_at.slice(0, 10)}</span></>] as [string, ReactNode]] : []),
    ...(x.cancel_reason ? [[l('ltCancelReason'), <span className="c-red">{x.cancel_reason}</span>] as [string, ReactNode]] : []),
  ] : [];

  return (
    <Dialog large bare icon="letter" title={x ? `${l('ltLetter')} ${x.number ?? ''}` : l('ltLetter')} subtitle={x?.person_name} onClose={onClose}
      footer={x && <>
        {statusChip(x.status, l)}
        {busy === 'archive' && <span className="muted small row" style={{ gap: 6 }}><Spinner size={13} />{l('ltSaveToDocs')}…</span>}
        <span className="grow" />
        <Button icon="copy" onClick={() => onOpen({ new: true, copyOf: x.id })} disabled={!can('letters.create')}>{l('ltRbCopy')}</Button>
        {x.status === 'issued' && <Button icon="check" onClick={() => setDelivering(true)} disabled={!can('letters.create')}>{l('ltRbDelivered')}</Button>}
        {x.status !== 'cancelled' && <Button icon="void" variant="danger" onClick={() => setCancelling(true)} disabled={!can('letters.cancel')}>{l('ltRbCancel')}</Button>}
        <Button icon="pdf" busy={busy === 'pdf'} onClick={() => void savePdf(x)}>PDF</Button>
        <Button variant="primary" icon="print" busy={busy === 'print'} disabled={x.status === 'cancelled'} onClick={() => void print()}>{l('ltRbPrint')}</Button>
      </>}>
      {!x ? <div className="empty"><Spinner /></div> : (
        <div className="lt-issued">
          <div className="lt-facts">
            <div className="lt-form-title"><Icon name="info" size={16} />{l('ltDetails')}</div>
            <div className="lt-note"><Icon name="lock" size={14} /><span>{l('ltReadOnly')}</span></div>
            <dl>
              {facts.map(([k, v]) => <div key={k} style={{ display: 'contents' }}><dt className="muted">{k}</dt><dd>{v}</dd></div>)}
            </dl>
            {x.copies_to.length > 0 && <>
              <div className="lt-form-title"><Icon name="copy" size={16} />{l('ltCopiesTo')}</div>
              <ul className="lt-copy-list">{x.copies_to.map((c) => <li key={c}>{c}</li>)}</ul>
            </>}
          </div>
          <PreviewPane big data={sheetOf(x, images)} onDetach={() => setDetached(true)} detached={detached} />
          {detached && <PreviewWindow title={`${l('ltLetter')} ${x.number ?? ''} · ${x.person_name}`} data={sheetOf(x, images)} onClose={() => setDetached(false)}
            actions={<>
              <Button icon="pdf" busy={busy === 'pdf'} onClick={() => void savePdf(x)}>PDF</Button>
              <Button variant="primary" icon="print" busy={busy === 'print'} disabled={x.status === 'cancelled'} onClick={() => void print()}>{l('ltRbPrint')}</Button>
            </>} />}
          <div ref={holder} className="lt-print-holder" aria-hidden><LetterSheet data={sheetOf(x, images)} /></div>
        </div>
      )}

      {cancelling && x && x.status !== 'cancelled' && (
        <MessageBox kind="warning" title={l('ltCancelLetter')} width={480} onClose={() => setCancelling(false)}
          buttons={[{ label: l('ltRbCancel'), primary: true, disabled: !reason.trim(), onClick: () => { setCancelling(false); void act('cancel', { reason }); } }, { label: t('close'), onClick: () => setCancelling(false), focus: true }]}>
          <p><b className="ltr">{x.number}</b> · {x.person_name}</p>
          <p className="muted small">{l('ltCancelHint')}</p>
          <TextArea label={l('ltCancelReason')} required value={reason} onValue={setReason} rows={3} />
        </MessageBox>
      )}
      {delivering && x && x.status === 'issued' && (
        <MessageBox kind="info" title={l('ltDeliveredTitle')} width={480} onClose={() => setDelivering(false)}
          buttons={[{ label: t('save'), primary: true, onClick: () => { setDelivering(false); void deliver(); } }, { label: t('cancel'), onClick: () => { setDelivering(false); setScan(null); } }]}>
          <p><b className="ltr">{x.number}</b> · {x.person_name}</p>
          <TextField label={l('ltDeliveredTo')} value={receivedBy} onValue={setReceivedBy} placeholder={x.person_name} />
          {owner && <>
            <div className="row" style={{ gap: 8, marginTop: 10 }}>
              <Button icon="scanner" onClick={() => scanInput.current?.click()}>{l('ltAttachScan')}</Button>
              {scan && <span className="muted small">{scan.name}</span>}
            </div>
            <input ref={scanInput} type="file" hidden accept="image/*,application/pdf" onChange={(e) => { setScan(e.target.files?.[0] ?? null); e.target.value = ''; }} />
          </>}
        </MessageBox>
      )}
    </Dialog>
  );
}
