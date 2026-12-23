import { useEffect, useId, useState } from 'react';
import { useI18n } from '../../lib/i18n';
import { useLookups } from '../../lib/lookups';
import type { PaperKind } from '../../lib/types';
import { guessType, openDoc, pdfPages, shrinkImage, sizeText, type UploadFile } from '../documents/docs';
import { CameraDialog, ScanDialog } from '../documents/Capture';
import { Button, Chip, DateField, SelectField, TextField } from '../../ui/controls';
import { Icon, type IconName } from '../../ui/Icon';
import { ImageField } from '../../ui/ImageUpload';
import { GroupBox } from '../../ui/layout';
import { LookupPicker } from '../../ui/LookupPicker';
import { Dialog, useToast } from '../../ui/popups';
import { useSettings } from '../../lib/settings';
import { newDegree, newPaper, sentPapers, type DegreeValues, type FormValues, type PaperValues, type SamePerson } from './api';
import { useRgText, type RgKey } from './text';

export type FormSec = 'general' | 'edu' | 'docs';
export const FORM_SECS: [FormSec, IconName, RgKey, RgKey][] = [['general', 'idcard', 'tGeneral', 'tGeneralH'], ['edu', 'grad', 'tEdu', 'tEduH'], ['docs', 'folder', 'tDocs', 'tDocsH']];
export const PAPER_KEY: Record<PaperKind, RgKey> = { cert: 'cert', receipt: 'dReceipt', iraq: 'dIraq', id: 'docId', signed: 'signed', other: 'dOther' };
const BLOOD = ['A+', 'A-', 'B+', 'B-', 'AB+', 'AB-', 'O+', 'O-'];
const MAX_DEGREES = 4;

/** Field name (as the API names it) => what is wrong. */
export type Errors = Record<string, string>;
export const formSection = (field: string): FormSec => (field.startsWith('degrees') ? 'edu' : field.startsWith('papers') ? 'docs' : 'general');

/** The fields the paper form asks for, checked before anything is sent. */
export function missing(v: FormValues, word: string, notEnglish: string): Errors {
  const out: Errors = {};
  for (const k of ['first_name', 'second_name', 'third_name', 'last_name', 'field_id', 'rank_id', 'birth_year', 'phone', 'branch_id'] as const) if (!v[k].trim()) out[k] = word;
  if (/[\u0600-\u06ff]/.test(v.name_en)) out.name_en = notEnglish;
  v.degrees.forEach((d, i) => { for (const k of ['education_level_id', 'department', 'graduation_year', 'university'] as const) if (!d[k].trim()) out[`degrees.${i}.${k}`] = word; });
  return out;
}

export function SameBox({ same }: { same: SamePerson[] }) {
  const w = useRgText();
  if (same.length === 0) return null;
  return (
    <div className="dup-box" role="status">
      <span className="row"><Icon name="alert" size={16} /><b>{w('dupTitle')}</b></span>
      {same.map((s) => (
        <span key={s.kind + s.id} className="row">
          <span className="ltr">{s.kind === 'engineer' ? `KEU ${s.keu_id}` : s.form_no}</span><span className="grow">{s.full_name}</span>
          <Chip tone={s.kind === 'engineer' ? 'ok' : 'info'}>{w(s.kind === 'engineer' ? 'dupMember' : 'dupForm')}</Chip>{s.phone && <span className="ltr muted">{s.phone}</span>}
        </span>
      ))}
    </div>
  );
}

function Trash({ off, onClick }: { off?: boolean; onClick: () => void }) {
  const w = useRgText();
  return <button type="button" className="iconbtn" aria-label={w('del')} title={w('del')} disabled={off} onClick={onClick}><Icon name="trash" size={15} /></button>;
}

/** Every degree of a person; also in the engineer's own form. */
export function DegreesEditor({ value, onValue, errors, max = MAX_DEGREES, min = 0, levelOnly, disabled }: {
  value: DegreeValues[]; onValue: (v: DegreeValues[]) => void; errors: Errors; max?: number; min?: number; disabled?: boolean;
  /** Only the degree itself is needed (engineers from the old system often miss the rest). */
  levelOnly?: boolean;
}) {
  const w = useRgText();
  const L = useLookups();
  const list = useId();
  const levels = L.options('education-levels');
  const set = (i: number, p: Partial<DegreeValues>) => onValue(value.map((x, k) => (k === i ? { ...x, ...p } : x)));
  const err = (i: number, k: string) => errors[`degrees.${i}.${k}`];
  // The next degree up is the likely one to add.
  const next = () => levels[Math.min(levels.length - 1, levels.findIndex((l) => l.value === value[value.length - 1]?.education_level_id) + 1)]?.value ?? '';
  return (
    <GroupBox title={w('gEdu')} icon="grad" columns={0} extra={<Button size="sm" icon="plus" disabled={disabled || value.length >= max} onClick={() => onValue([...value, newDegree(next())])}>{w('addRow')}</Button>}>
      <datalist id={list}>{L.list('universities').map((u) => <option key={u.id} value={u.name_ku} />)}</datalist>
      <div className="col" style={{ gap: 12 }}>
        {value.length === 0 && <span className="muted small">—</span>}
        {value.map((x, i) => (
          <div key={x.key} className="rg-card"><b className="rg-n">{i + 1}</b><div className="rg-deg">
            <SelectField label={w('degree')} required value={x.education_level_id} onValue={(y) => set(i, { education_level_id: y })} options={levels} placeholder="—" error={err(i, 'education_level_id')} disabled={disabled} />
            <TextField label={w('dept')} required={!levelOnly} value={x.department} onValue={(y) => set(i, { department: y })} error={err(i, 'department')} readOnly={disabled} />
            <TextField label={w('gradYear')} required={!levelOnly} ltr value={x.graduation_year} onValue={(y) => set(i, { graduation_year: digits(y).slice(0, 4) })} error={err(i, 'graduation_year')} readOnly={disabled} />
            <TextField label={w('uni')} required={!levelOnly} list={list} value={x.university} onValue={(y) => set(i, { university: y })} fieldClass="rg-two" error={err(i, 'university')} readOnly={disabled} />
            <TextField label={w('country')} value={x.country} onValue={(y) => set(i, { country: y })} error={err(i, 'country')} readOnly={disabled} />
          </div><Trash off={disabled || value.length <= min} onClick={() => onValue(value.filter((_, k) => k !== i))} /></div>
        ))}
      </div>
    </GroupBox>
  );
}

/** Kurdish and Arabic digits as 0-9; everything else goes. */
export const digits = (s: string) => s.replace(/[٠-٩]/g, (c) => String(c.charCodeAt(0) - 0x660)).replace(/[۰-۹]/g, (c) => String(c.charCodeAt(0) - 0x6f0)).replace(/\D/g, '');

/** Scan, camera or a file from the PC; the file is kept in the form and sent when it is saved. */
export function FileButtons({ name, onFile, compact }: { name: string; onFile: (f: UploadFile) => void; compact?: boolean }) {
  const w = useRgText();
  const { t } = useI18n();
  const toast = useToast();
  const { photoMaxSide } = useSettings();
  const [open, setOpen] = useState<'scan' | 'camera' | null>(null);
  const id = useId();
  const pick = async (file: File | undefined) => {
    if (!file) return;
    if (file.size > 100 * 1024 * 1024) return toast(t('dmTooBig'), 'bad');
    const type = file.type || guessType(file.name);
    onFile(type.startsWith('image/') ? await shrinkImage(file, file.name, photoMaxSide) : { name: file.name, type, data: file, pages: type === 'application/pdf' ? await pdfPages(file) : undefined });
  };
  return (
    <>
      <Button size="sm" icon="scanner" title={w('scanSigned')} aria-label={w('scanSigned')} onClick={() => setOpen('scan')}>{compact ? null : w('scanSigned')}</Button>
      <Button size="sm" icon="camera" title={w('cam')} aria-label={w('cam')} onClick={() => setOpen('camera')} />
      <Button size="sm" icon="upload" title={w('fromPc')} aria-label={w('fromPc')} onClick={(e) => (e.currentTarget.ownerDocument.getElementById(id) as HTMLInputElement | null)?.click()} />
      <input id={id} type="file" hidden accept="image/*,application/pdf" onChange={(e) => { void pick(e.target.files?.[0]); e.target.value = ''; }} />
      {open === 'scan' && <ScanDialog name={name} onFile={onFile} onClose={() => setOpen(null)} />}
      {open === 'camera' && <CameraDialog name={name} onFile={onFile} onClose={() => setOpen(null)} />}
    </>
  );
}

const ext = (name: string) => (name.split('.').pop() ?? '').slice(0, 4).toUpperCase();

type Paper = Pick<PaperValues, 'document' | 'file'>;

const isPicture = ({ file, document }: Paper) => (file?.type ?? document?.mime_type ?? '').startsWith('image/');

/** A link to show the file with: one just added is still only on this PC. */
function useFileUrl({ file, document }: Paper, small = false): string | null {
  const [url, setUrl] = useState<string | null>(null);
  const saved = (small ? document?.thumb_url : null) ?? document?.view_url ?? null;
  useEffect(() => {
    if (!file) return setUrl(saved);
    const u = URL.createObjectURL(new Blob([file.data], { type: file.type }));
    setUrl(u);
    return () => URL.revokeObjectURL(u);
  }, [file, saved]);
  return url;
}

/** A scan or PDF in its own window. A picture fits the window; a click makes it large enough to read. */
function PaperPreview({ paper, title, onClose }: { paper: Paper; title: string; onClose: () => void }) {
  const { t } = useI18n();
  const url = useFileUrl(paper);
  const [large, setLarge] = useState(false);
  const name = paper.file?.name ?? paper.document?.original_name ?? '';
  const image = isPicture(paper);
  const turn = paper.document?.rotation ? { transform: `rotate(${paper.document.rotation}deg)` } : undefined;
  return (
    <Dialog icon="eye" title={title} subtitle={<bdi>{name}</bdi>} width={820} height={900} bare onClose={onClose} footer={<>
      {image && <Button icon={large ? 'zoomout' : 'zoomin'} onClick={() => setLarge(!large)}>{t(large ? 'ivFit' : 'dmZoomIn')}</Button>}
      <span className="grow" /><Button onClick={onClose}>{t('close')}</Button>
    </>}>
      <div className="rg-view">
        {url && (image ? <img src={url} alt={name} className={large ? 'large' : ''} style={turn} onClick={() => setLarge(!large)} /> : <iframe title={name} src={`${url}#view=FitH`} />)}
      </div>
    </Dialog>
  );
}

/** The scan itself, small; a PDF shows its icon. */
function PaperThumb({ paper }: { paper: Paper }) {
  const url = useFileUrl(paper, true);
  if (!isPicture(paper) || !url) return <Icon name={isPicture(paper) ? 'image' : 'pdf'} className={isPicture(paper) ? 'c-blue' : 'c-red'} size={26} />;
  return <img src={url} alt="" />;
}

/** The file of one paper: look at it or take it away, or the buttons that add one. */
export function PaperFile({ paper, name, onChange, compact }: { paper: Paper; name: string; onChange: (p: Paper) => void; compact?: boolean }) {
  const w = useRgText();
  const { t } = useI18n();
  const [view, setView] = useState(false);
  const shown = paper.file?.name ?? paper.document?.original_name;
  if (!shown) {
    const buttons = <FileButtons name={name} compact={compact} onFile={(file) => onChange({ file, document: null })} />;
    return compact ? buttons : (
      <div className="rg-file">
        <div className="rg-file-name none"><Icon name="doc" size={26} /><span>{w('noFile')}</span></div>
        <div className="row">{buttons}</div>
      </div>
    );
  }
  // A saved file with no link here (storage not set up) opens the old way, which says what is wrong.
  const look = () => { if (paper.file || paper.document?.view_url) setView(true); else if (paper.document) void openDoc(paper.document); };
  const remove = () => onChange({ file: null, document: null });
  return (
    <>
      {compact ? (
        <>
          <Button size="sm" icon="eye" title={`${t('dmView')}: ${shown}`} onClick={look}>{ext(shown)}</Button>
          <Button size="sm" icon="x" title={w('removeFile')} aria-label={w('removeFile')} onClick={remove} />
        </>
      ) : (
        <div className="rg-file">
          <button type="button" className="rg-file-name" title={shown} onClick={look}>
            <PaperThumb paper={paper} />
            <span className="col"><bdi className="ellipsis">{shown}</bdi><span className="muted small"><bdi>{sizeText(paper.file?.data.size ?? paper.document?.size_bytes ?? null)}</bdi>{paper.file && <> · <span className="c-amber" title={w('notSentHint')}>{w('notSent')}</span></>}</span></span>
          </button>
          <div className="row"><Button size="sm" icon="eye" onClick={look}>{t('dmView')}</Button><Button size="sm" icon="trash" title={w('removeFile')} onClick={remove}>{w('takeOff')}</Button></div>
        </div>
      )}
      {view && <PaperPreview paper={paper} title={name} onClose={() => setView(false)} />}
    </>
  );
}

/** The fields of the paper form in vertical tabs; used at the desk and again when completing. */
export function FormFields({ sec, v, set, errors, same }: { sec: FormSec; v: FormValues; set: (p: Partial<FormValues>) => void; errors: Errors; same: SamePerson[] }) {
  const w = useRgText();
  if (sec === 'edu') return <DegreesEditor value={v.degrees} onValue={(degrees) => set({ degrees })} errors={errors} min={1} />;

  if (sec === 'docs') {
    const doc = (i: number, p: Partial<PaperValues>) => set({ papers: v.papers.map((x, k) => (k === i ? { ...x, ...p } : x)) });
    const sent = sentPapers(v);
    const err = (x: PaperValues, k: string) => errors[`papers.${sent.indexOf(x)}.${k}`];
    const kinds = Object.keys(PAPER_KEY) as PaperKind[];
    return (
      <GroupBox title={w('tDocs')} icon="folder" columns={0} extra={<Button size="sm" icon="plus" onClick={() => set({ papers: [...v.papers, newPaper('other')] })}>{w('addDoc')}</Button>}>
        <div className="rg-docs">
          {(['dType', 'dNote', 'dNo', 'dDate', 'dFile'] as const).map((k) => <span key={k} className="muted small">{w(k)}</span>)}<span />
          {v.papers.map((x, i) => (
            <div key={x.key} style={{ display: 'contents' }}>
              <SelectField aria-label={w('dType')} value={x.kind} onValue={(y) => doc(i, { kind: y as PaperKind })} options={kinds.map((k) => ({ value: k, label: w(PAPER_KEY[k]) }))} />
              <TextField aria-label={w('dNote')} value={x.note} onValue={(y) => doc(i, { note: y })} maxLength={150} error={err(x, 'note')} />
              <TextField aria-label={w('dNo')} ltr value={x.doc_no} onValue={(y) => doc(i, { doc_no: y })} maxLength={50} error={err(x, 'doc_no')} />
              <DateField label="" value={x.doc_date} onValue={(y) => doc(i, { doc_date: y })} error={err(x, 'doc_date')} />
              <div className="row" style={{ gap: 5 }}><PaperFile compact paper={x} name={w(PAPER_KEY[x.kind])} onChange={(p) => doc(i, p)} /></div>
              <Trash onClick={() => set({ papers: v.papers.filter((_, k) => k !== i) })} />
              {err(x, 'document_id') && <span className="err rg-span">{err(x, 'document_id')}</span>}
            </div>
          ))}
        </div>
        <div className="note-box" style={{ marginTop: 14 }}><Icon name="print" size={15} /><span>{w('docsPrint')}</span></div>
      </GroupBox>
    );
  }

  const text = (k: 'first_name' | 'second_name' | 'third_name' | 'last_name' | 'name_en' | 'birth_year' | 'phone' | 'address' | 'work_address') => ({ value: v[k], onValue: (x: string) => set({ [k]: x }), error: errors[k] });
  const pick = (k: 'field_id' | 'rank_id' | 'branch_id') => ({ value: v[k], onValue: (x: string) => set({ [k]: x }), error: errors[k] });
  return (
    <>
      <SameBox same={same} />
      <div className="eg">
        <div className="eg-col">
          <GroupBox title={w('gName')} icon="user" columns={2}>
            <TextField label={w('n1')} required dir="rtl" {...text('first_name')} />
            <TextField label={w('n2')} required dir="rtl" {...text('second_name')} />
            <TextField label={w('n3')} required dir="rtl" {...text('third_name')} />
            <TextField label={w('n4')} required dir="rtl" {...text('last_name')} />
            <TextField label={w('nameEn')} ltr maxLength={150} fieldClass="rg-span" hint={w('nameEnHint')} {...text('name_en')} />
          </GroupBox>
          <GroupBox title={w('gPerson')} icon="idcard" columns={2}>
            <LookupPicker label={w('field')} required type="fields" filter={(f) => !f.parent_id} {...pick('field_id')} />
            <LookupPicker label={w('rank')} required type="engineer-ranks" {...pick('rank_id')} />
            <TextField label={w('birthYear')} required ltr {...text('birth_year')} onValue={(x) => set({ birth_year: digits(x).slice(0, 4) })} />
            <SelectField label={w('blood')} value={v.blood_group} onValue={(x) => set({ blood_group: x })} placeholder="—" options={BLOOD.map((b) => ({ value: b, label: b }))} error={errors.blood_group} />
            <TextField label={w('phone')} required ltr {...text('phone')} />
            <LookupPicker label={w('branch')} required type="branches" {...pick('branch_id')} />
            <TextField label={w('home')} {...text('address')} />
            <TextField label={w('work')} {...text('work_address')} />
          </GroupBox>
        </div>
        <GroupBox title={w('gPhoto')} icon="camera" columns={0} className="eg-photo">
          <PhotoField v={v} set={set} />
          {errors.photo_document_id && <span className="err">{errors.photo_document_id}</span>}
        </GroupBox>
      </div>
    </>
  );
}

export function PhotoField({ v, set, height = 190 }: { v: FormValues; set: (p: Partial<FormValues>) => void; height?: number }) {
  const w = useRgText();
  return <ImageField url={v.photo?.url ?? null} height={height} stacked hint={w('photoHint')} onPick={(blob) => set({ photo: { id: null, url: URL.createObjectURL(blob), blob } })} onRemove={() => set({ photo: null })} />;
}
