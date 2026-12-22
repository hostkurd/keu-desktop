import { useCallback, useEffect, useRef, useState } from 'react';
import { ApiError } from '../../lib/api';
import { useI18n } from '../../lib/i18n';
import { SCAN_DPIS, useSettings } from '../../lib/settings';
import { Button, Checkbox, Segmented, SelectField, Spinner, TextArea, TextField } from '../../ui/controls';
import { Icon } from '../../ui/Icon';
import { LookupPicker } from '../../ui/LookupPicker';
import { Dialog, useToast } from '../../ui/popups';
import {
  canScan, canvasJpeg, guessType, imagesToPdf, listScanners, pdfPages, scanPages, shrinkImage, sizeText, uploadOne, useRefreshDocs,
  type Owner, type OwnerRef, type Scanner, type UploadFile,
} from './docs';

/**
 * Adding documents: files from the computer, photos from a camera, pages
 * from a scanner. Several pages become one PDF when Settings › Files and
 * scanning says so (the default).
 */

export function TypePicker({ owner, value, onValue }: { owner: Owner; value: string; onValue: (v: string) => void }) {
  const { t } = useI18n();
  return <LookupPicker label={t('dmDocType')} type="document-categories" value={value} onValue={onValue} filter={(c) => !c.applies_to || c.applies_to === owner} />;
}

/** Title, type and note as typed. */
type Meta = { title: string; type: string; note: string };
/** Title, type and note as saved. */
type MetaOut = { title: string | null; category_id: number | null; note: string | null };
const NO_META: Meta = { title: '', type: '', note: '' };
const metaOut = (m: Meta): MetaOut => ({ title: m.title.trim() || null, category_id: m.type ? Number(m.type) : null, note: m.note.trim() || null });

/** The details that page/file 1 (and anything without its own) gets. */
const MAIN = 0;

/**
 * Title, type and note for each page or file. MAIN holds the first one's
 * details; the others keep their own under their key, and an empty field
 * takes the first one's value.
 */
function useItemMeta() {
  const [map, setMap] = useState<Record<number, Meta>>({});
  const get = (key: number) => map[key] ?? NO_META;
  const set = (key: number, patch: Partial<Meta>) => setMap((m) => ({ ...m, [key]: { ...(m[key] ?? NO_META), ...patch } }));
  /** The details of the item at `index` (key), empty fields filled from the first. */
  const resolved = (index: number, key: number): Meta => {
    const first = get(MAIN);
    if (index === 0) return first;
    const own = get(key);
    return { title: own.title.trim() || first.title, type: own.type || first.type, note: own.note.trim() || first.note };
  };
  /** Page/file 1 was removed: the next one becomes first and keeps what it showed. */
  const firstRemoved = (nextKey: number | undefined) => {
    if (nextKey === undefined) return;
    setMap((m) => {
      const first = m[MAIN] ?? NO_META, own = m[nextKey] ?? NO_META;
      return { ...m, [MAIN]: { title: own.title.trim() || first.title, type: own.type || first.type, note: own.note.trim() || first.note } };
    });
  };
  return { get, set, resolved, firstRemoved, main: () => metaOut(get(MAIN)) };
}

function MetaFields({ owner, value, onChange, titleHint, titlePlaceholder, columns = 1 }: {
  owner: Owner; value: Meta; onChange: (patch: Partial<Meta>) => void; titleHint?: string; titlePlaceholder?: string; columns?: 1 | 2;
}) {
  const { t } = useI18n();
  return (
    <div className={`form-grid cols-${columns}`} style={{ padding: 0 }}>
      <TextField label={t('dmTitle')} value={value.title} onValue={(title) => onChange({ title })} hint={titleHint} placeholder={titlePlaceholder} maxLength={200} />
      <TypePicker owner={owner} value={value.type} onValue={(type) => onChange({ type })} />
      <TextArea label={t('note')} value={value.note} onValue={(note) => onChange({ note })} rows={2} fieldClass={columns === 2 ? 'span-2' : undefined} />
    </div>
  );
}

/**
 * The details form of one page or file when each is saved on its own:
 * which one it is, and that empty fields take the first one's details.
 */
function ItemMetaFields({ owner, meta, index, itemKey, label, kind, columns }: {
  owner: Owner; meta: ReturnType<typeof useItemMeta>; index: number; itemKey: number; label: string; kind: 'page' | 'file'; columns?: 1 | 2;
}) {
  const { t } = useI18n();
  const key = index === 0 ? MAIN : itemKey;
  const first = meta.get(MAIN);
  return (
    <div className="col" style={{ gap: 6 }}>
      <div className="row" style={{ gap: 6, alignItems: 'baseline' }}>
        <b className="small ellipsis">{t('dmDetailsOf')}: {label}</b>
      </div>
      <span className="muted small">{index === 0 ? (kind === 'page' ? t('dmFirstPageForAll') : t('dmFirstFileForAll')) : (kind === 'page' ? t('dmEmptyUsesFirstPage') : t('dmEmptyUsesFirstFile'))}</span>
      <MetaFields owner={owner} value={meta.get(key)} onChange={(patch) => meta.set(key, patch)} columns={columns}
        titlePlaceholder={index > 0 && first.title.trim() ? (kind === 'page' ? `${first.title.trim()} (${index + 1})` : first.title.trim()) : undefined} />
    </div>
  );
}

/* ---- Upload files -------------------------------------------------------- */

type Queued = { key: number; file: File; state: 'wait' | 'prep' | 'up' | 'done' | 'bad'; note?: string; size?: number };

export function UploadDialog({ owner, files, onClose }: { owner: OwnerRef; files?: File[]; onClose: () => void }) {
  const { t, number } = useI18n();
  const s = useSettings();
  const toast = useToast();
  const refresh = useRefreshDocs();
  const meta = useItemMeta();
  const [queue, setQueue] = useState<Queued[]>([]);
  const [selected, setSelected] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);
  const [combine, setCombine] = useState(s.onePdf);
  const picker = useRef<HTMLInputElement>(null);
  const nextKey = useRef(1);

  const add = useCallback((list: File[]) => {
    const tooBig = list.filter((f) => f.size > 100 * 1024 * 1024);
    if (tooBig.length) toast(`${t('dmTooBig')}: ${tooBig.map((f) => f.name).join(', ')}`, 'bad');
    setQueue((q) => [...q, ...list.filter((f) => f.size <= 100 * 1024 * 1024 && f.size > 0).map((file) => ({ key: nextKey.current++, file, state: 'wait' as const }))]);
  }, [t, toast]);
  useEffect(() => { if (files?.length) add(files); }, [files, add]);
  useEffect(() => {
    // The first file's name is a fair title.
    if (!meta.get(MAIN).title && queue[0]) meta.set(MAIN, { title: queue[0].file.name.replace(/\.[^.]+$/, '').replace(/[_-]+/g, ' ') });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [queue[0]?.key]);

  const images = queue.filter((q) => /^image\/(jpeg|png|webp|bmp)$/.test(q.file.type || guessType(q.file.name)));
  const joinable = images.length > 1 && images.length === queue.length;
  const set = (key: number, patch: Partial<Queued>) => setQueue((q) => q.map((x) => (x.key === key ? { ...x, ...patch } : x)));
  // Saved one by one (not joined into a PDF): each file can have its own details.
  const perFile = queue.length > 1 && !(joinable && combine);
  const selIndex = Math.max(0, queue.findIndex((q) => q.key === selected));
  const removeQueued = (key: number) => {
    if (queue[0]?.key === key) meta.firstRemoved(queue[1]?.key);
    setQueue((x) => x.filter((y) => y.key !== key));
  };

  const start = async () => {
    setBusy(true);
    const m = meta.main();
    let failed = 0;
    try {
      if (joinable && combine) {
        queue.forEach((q) => set(q.key, { state: 'prep' }));
        const pages = [];
        for (const q of queue) pages.push({ data: (await shrinkImage(q.file, q.file.name, s.photoMaxSide)).data });
        const pdf = await imagesToPdf(pages, m.title);
        queue.forEach((q) => set(q.key, { state: 'up' }));
        await uploadOne(owner, { name: `${(m.title ?? 'document').replace(/[\\/:*?"<>|]+/g, '_')}.pdf`, type: 'application/pdf', data: pdf, pages: pages.length }, m);
        queue.forEach((q) => set(q.key, { state: 'done' }));
      } else {
        for (const [i, q] of queue.entries()) {
          if (q.state === 'done') continue;
          try {
            set(q.key, { state: 'prep' });
            const type = q.file.type || guessType(q.file.name);
            const file: UploadFile = type.startsWith('image/') ? await shrinkImage(q.file, q.file.name, s.photoMaxSide)
              : { name: q.file.name, type, data: q.file, pages: type === 'application/pdf' ? await pdfPages(q.file) : undefined };
            set(q.key, { state: 'up', size: file.data.size });
            await uploadOne(owner, file, metaOut(meta.resolved(i, q.key)));
            set(q.key, { state: 'done' });
          } catch (e) {
            failed++;
            set(q.key, { state: 'bad', note: e instanceof ApiError ? e.message : e instanceof Error ? e.message : t('error') });
          }
        }
      }
    } catch (e) {
      failed = queue.length;
      queue.forEach((q) => set(q.key, { state: 'bad', note: e instanceof ApiError ? e.message : e instanceof Error ? e.message : t('error') }));
    } finally {
      setBusy(false);
      await refresh(owner);
    }
    if (failed === 0) { toast(t('dmUploadDone')); onClose(); } else toast(`${number(failed)} ${t('dmUploadFailed')}`, 'bad');
  };

  return (
    <Dialog icon="upload" title={t('dmUploadTitle')} subtitle={owner.name} width={760} onClose={() => !busy && onClose()} closeOnOverlay={false}
      footer={<>
        <span className="muted small">{s.photoMaxSide ? t('dmPhotosSmaller') : ''}</span>
        <span className="grow" />
        <Button onClick={onClose} disabled={busy}>{t('cancel')}</Button>
        <Button variant="primary" icon="upload" busy={busy} disabled={queue.length === 0 || queue.every((q) => q.state === 'done')} onClick={() => void start()}>
          {t('dmUpload')}{queue.length ? ` (${number(queue.length)})` : ''}
        </Button>
      </>}>
      <div className="fm-dropzone" onDragOver={(e) => e.preventDefault()} onDrop={(e) => { e.preventDefault(); add(Array.from(e.dataTransfer.files)); }}>
        <Icon name="upload" size={30} className="c-blue" />
        <div><b>{t('dmDropFiles')}</b> {t('dmOr')} <button type="button" className="link-btn" onClick={() => picker.current?.click()}>{t('dmChooseFiles')}</button></div>
        <div className="muted small">{t('dmFileKinds')}</div>
        <input ref={picker} type="file" multiple hidden onChange={(e) => { add(Array.from(e.target.files ?? [])); e.target.value = ''; }} />
      </div>
      {queue.length > 0 && (
        <div className="fm-queue">
          {queue.map((q, i) => {
            const pdf = (q.file.type || guessType(q.file.name)) === 'application/pdf';
            const own = meta.resolved(i, q.key);
            return (
              <div key={q.key} className={`fm-qrow ${perFile ? 'pick' : ''} ${perFile && i === selIndex ? 'on' : ''}`} onClick={() => perFile && setSelected(q.key)}>
                <Icon name={pdf ? 'pdf' : (q.file.type || guessType(q.file.name)).startsWith('image/') ? 'image' : 'doc'} className={pdf ? 'c-red' : 'c-blue'} size={22} />
                <div className="col grow" style={{ gap: 4, minWidth: 0 }}>
                  <div className="row" style={{ gap: 8 }}>
                    <span className="grow ellipsis">{q.file.name}</span>
                    <span className="muted small ltr nowrap">{sizeText(q.file.size)}{q.size && q.size < q.file.size ? ` → ${sizeText(q.size)}` : ''}</span>
                  </div>
                  <div className="fm-bar"><span className={q.state === 'done' ? 'ok' : q.state === 'bad' ? 'bad' : q.state === 'wait' ? '' : 'run'} style={{ width: q.state === 'wait' ? '0%' : '100%' }} /></div>
                  {perFile && own.title.trim() && <span className="muted small ellipsis">{own.title.trim()}</span>}
                  {q.note && <span className="small c-red">{q.note}</span>}
                </div>
                <span className="small nowrap" style={{ width: 96, textAlign: 'end' }}>
                  {q.state === 'done' ? <span className="c-green">{t('dmDone')}</span> : q.state === 'up' ? t('dmSending') : q.state === 'prep' ? t('dmPreparing') : q.state === 'bad' ? <span className="c-red">{t('dmFailed')}</span> : <span className="muted">{t('dmWaiting')}</span>}
                </span>
                <button type="button" className="icon-btn" title={t('dmRemove')} disabled={busy} onClick={(e) => { e.stopPropagation(); removeQueued(q.key); }}><Icon name="x" size={14} /></button>
              </div>
            );
          })}
        </div>
      )}
      {perFile && <div className="muted small" style={{ marginTop: 6 }}>{t('dmClickFileToEdit')}</div>}
      <div style={{ marginTop: 14 }}>
        {perFile
          ? <ItemMetaFields owner={owner.owner} meta={meta} index={selIndex} itemKey={queue[selIndex].key} label={`${selIndex + 1}. ${queue[selIndex].file.name}`} kind="file" columns={2} />
          : <MetaFields owner={owner.owner} value={meta.get(MAIN)} onChange={(p) => meta.set(MAIN, p)} titleHint={queue.length > 1 ? t('dmForAllFiles') : undefined} columns={2} />}
      </div>
      {joinable && <div style={{ marginTop: 8 }}><Checkbox label={`${t('dmJoinPhotos')} (${number(images.length)} ${t('dmPages')})`} checked={combine} onValue={setCombine} /></div>}
    </Dialog>
  );
}

/* ---- Pages strip (camera and scanner) ----------------------------------- */

export type CapturedPage = { key: number; data: Blob; url: string; rotation: number };

/** Camera and scanner keep one size: many pages scroll inside the side panel
 *  instead of making the window taller than the screen, which hid Save and
 *  Cancel (Khalat, 2026-12-21). */
const CAPTURE_HEIGHT = () => Math.max(560, Math.min(820, window.screen.availHeight - 80));

function PagesStrip({ pages, active, onPick, onRotate, onRemove, addLabel, onAdd }: {
  pages: CapturedPage[]; active: number; onPick: (i: number) => void; onRotate: (i: number) => void; onRemove: (i: number) => void; addLabel: string; onAdd?: () => void;
}) {
  const { t } = useI18n();
  // A new page shows at once: the list scrolls to the end when pages are added.
  const box = useRef<HTMLDivElement>(null);
  const count = useRef(pages.length);
  useEffect(() => {
    if (pages.length > count.current && box.current) box.current.scrollTop = box.current.scrollHeight;
    count.current = pages.length;
  }, [pages.length]);
  return (
    // The scroller wraps the grid: a grid that scrolls itself squeezed its rows flat.
    <div className="fm-strip-scroll" ref={box}><div className="fm-strip">
      {pages.map((p, i) => (
        <div key={p.key} className={`fm-page ${i === active ? 'on' : ''}`} onClick={() => onPick(i)}>
          <img src={p.url} alt="" className={`rot${p.rotation}`} />
          <span className="fm-pno">{i + 1}</span>
          <span className="fm-pact">
            <button type="button" title={t('dmRotate')} onClick={(e) => { e.stopPropagation(); onRotate(i); }}><Icon name="rotate" size={13} /></button>
            <button type="button" title={t('dmRemove')} onClick={(e) => { e.stopPropagation(); onRemove(i); }}><Icon name="trash" size={13} /></button>
          </span>
        </div>
      ))}
      {onAdd && <button type="button" className="fm-page add" onClick={onAdd}><Icon name="plus" size={20} /><span className="small">{addLabel}</span></button>}
    </div></div>
  );
}

/**
 * Where the pages go: into a record's documents, or back as one file to a
 * form that sends it when the form is saved (`onFile`).
 */
type CaptureTarget = { owner: OwnerRef; name?: undefined; onFile?: undefined } | { owner?: undefined; name: string; onFile: (file: UploadFile) => void };

/** Pages taken with the camera or scanner, and saving them (one PDF, or an image each). */
function useCaptured({ owner, name, onFile }: CaptureTarget, onDone: () => void) {
  const { t, number } = useI18n();
  const meta = useItemMeta();
  const s = useSettings();
  const toast = useToast();
  const refresh = useRefreshDocs();
  const [pages, setPages] = useState<CapturedPage[]>([]);
  const [active, setActive] = useState(0);
  const [saving, setSaving] = useState(false);
  const key = useRef(1);
  useEffect(() => () => pages.forEach((p) => URL.revokeObjectURL(p.url)), []); // eslint-disable-line react-hooks/exhaustive-deps

  const add = (blobs: Blob[]) => {
    setPages((p) => {
      const next = [...p, ...blobs.map((data) => ({ key: key.current++, data, url: URL.createObjectURL(data), rotation: 0 }))];
      setActive(next.length - 1);
      return next;
    });
  };
  const rotate = (i: number) => setPages((p) => p.map((x, j) => (j === i ? { ...x, rotation: (x.rotation + 90) % 360 } : x)));
  const remove = (i: number) => {
    if (i === 0) meta.firstRemoved(pages[1]?.key);
    setPages((p) => { URL.revokeObjectURL(p[i].url); const next = p.filter((_, j) => j !== i); setActive(Math.max(0, Math.min(active, next.length - 1))); return next; });
  };
  // Saved as separate images: each page can have its own details.
  const perPage = !onFile && !s.onePdf && pages.length > 1;

  const save = async () => {
    setSaving(true);
    const main = meta.main();
    try {
      if (onFile) {
        // One image stays an image; several pages are one PDF.
        onFile(pages.length === 1
          ? { name: `${name}.jpg`, type: 'image/jpeg', data: await turned(pages[0]) }
          : { name: `${name}.pdf`, type: 'application/pdf', data: await imagesToPdf(pages.map((p) => ({ data: p.data, rotation: p.rotation })), name), pages: pages.length });
        return onDone();
      }
      const safe = (title: string | null) => (title ?? 'document').replace(/[\\/:*?"<>|]+/g, '_');
      const base = safe(main.title);
      if (s.onePdf || pages.length === 1) {
        if (pages.length === 1 && !s.onePdf) {
          await uploadOne(owner, { name: `${base}.jpg`, type: 'image/jpeg', data: await turned(pages[0]) }, main);
        } else {
          const pdf = await imagesToPdf(pages.map((p) => ({ data: p.data, rotation: p.rotation })), main.title);
          await uploadOne(owner, { name: `${base}.pdf`, type: 'application/pdf', data: pdf, pages: pages.length }, main);
        }
      } else {
        for (const [i, p] of pages.entries()) {
          // A page without its own title gets the first page's title and its number.
          const own = i > 0 && meta.get(p.key).title.trim();
          const m = metaOut(meta.resolved(i, p.key));
          const title = own ? m.title : main.title ? `${main.title} (${i + 1})` : null;
          await uploadOne(owner, { name: own ? `${safe(title)}.jpg` : `${base} (${i + 1}).jpg`, type: 'image/jpeg', data: await turned(p) }, { ...m, title });
        }
      }
      await refresh(owner);
      toast(t('dmUploadDone'));
      onDone();
    } catch (e) {
      toast(e instanceof ApiError ? e.message : `${t('error')}${e instanceof Error ? `: ${e.message}` : ''}`, 'bad');
    } finally {
      setSaving(false);
    }
  };

  const saveLabel = onFile ? t('dmUseFile') : s.onePdf || pages.length === 1
    ? (s.onePdf ? `${t('dmSavePdf')} · ${number(pages.length)} ${t('dmPages')}` : t('save'))
    : `${t('dmSaveImages')} (${number(pages.length)})`;
  return { pages, active, setActive, add, rotate, remove, save, saving, saveLabel, onePdf: onFile ? pages.length > 1 : s.onePdf, meta, perPage };
}

/** Details of the pages: one set, or (separate images) the chosen page's own. */
function CapturedMeta({ owner, cap }: { owner: Owner; cap: ReturnType<typeof useCaptured> }) {
  const { t } = useI18n();
  if (!cap.perPage) return <MetaFields owner={owner} value={cap.meta.get(MAIN)} onChange={(p) => cap.meta.set(MAIN, p)} />;
  const i = Math.min(cap.active, cap.pages.length - 1);
  return (
    <>
      <span className="muted small">{t('dmClickPageToEdit')}</span>
      <ItemMetaFields owner={owner} meta={cap.meta} index={i} itemKey={cap.pages[i].key} label={`${t('dmPage')} ${i + 1}`} kind="page" />
    </>
  );
}

/** A page image turned as the person turned it (for saving as separate images). */
async function turned(p: CapturedPage): Promise<Blob> {
  if (!p.rotation) return p.data;
  const img = new Image();
  img.src = p.url;
  await img.decode();
  const c = document.createElement('canvas');
  const side = p.rotation % 180 !== 0;
  c.width = side ? img.naturalHeight : img.naturalWidth;
  c.height = side ? img.naturalWidth : img.naturalHeight;
  const ctx = c.getContext('2d')!;
  ctx.translate(c.width / 2, c.height / 2);
  ctx.rotate((p.rotation * Math.PI) / 180);
  ctx.drawImage(img, -img.naturalWidth / 2, -img.naturalHeight / 2);
  return canvasJpeg(c, 0.88);
}

function SaveHint({ onePdf }: { onePdf: boolean }) {
  const { t } = useI18n();
  return <span className="muted small">{onePdf ? t('dmAllOnePdf') : t('dmEachImage')} ({t('dmSettingsPath')})</span>;
}

/* ---- Camera -------------------------------------------------------------- */

export function CameraDialog({ onClose, ...target }: CaptureTarget & { onClose: () => void }) {
  const { t } = useI18n();
  const s = useSettings();
  const cap = useCaptured(target, onClose);
  const video = useRef<HTMLVideoElement>(null);
  const [cameras, setCameras] = useState<MediaDeviceInfo[]>([]);
  const [camera, setCamera] = useState(s.cameraId);
  const [error, setError] = useState('');
  const [crop, setCrop] = useState(true);
  const [flash, setFlash] = useState(false);
  // A clicked page shows large in place of the camera picture, until "Back to camera" or the next photo.
  const [viewing, setViewing] = useState(false);

  useEffect(() => {
    let stream: MediaStream | null = null;
    let stopped = false;
    setError('');
    (async () => {
      try {
        stream = await navigator.mediaDevices.getUserMedia({
          video: camera ? { deviceId: { exact: camera }, width: { ideal: 3840 }, height: { ideal: 2160 } } : { width: { ideal: 3840 }, height: { ideal: 2160 } },
        });
        if (stopped) { stream.getTracks().forEach((tr) => tr.stop()); return; }
        if (video.current) video.current.srcObject = stream;
        const list = (await navigator.mediaDevices.enumerateDevices()).filter((d) => d.kind === 'videoinput');
        setCameras(list);
      } catch (e) {
        setError(e instanceof DOMException && e.name === 'NotFoundError' ? t('dmNoCamera') : e instanceof DOMException && e.name === 'NotAllowedError' ? t('dmCameraBlocked') : t('dmCameraFailed'));
      }
    })();
    return () => { stopped = true; stream?.getTracks().forEach((tr) => tr.stop()); };
  }, [camera, t]);

  const take = async () => {
    const v = video.current;
    setViewing(false);
    if (!v || !v.videoWidth) return;
    // "Crop to the page": the green A4 frame in the middle of the picture.
    let sx = 0, sy = 0, sw = v.videoWidth, sh = v.videoHeight;
    if (crop) {
      sh = Math.round(v.videoHeight * 0.86);
      sw = Math.min(v.videoWidth, Math.round(sh / Math.SQRT2));
      sx = Math.round((v.videoWidth - sw) / 2);
      sy = Math.round((v.videoHeight - sh) / 2);
    }
    const c = document.createElement('canvas');
    c.width = sw; c.height = sh;
    c.getContext('2d')!.drawImage(v, sx, sy, sw, sh, 0, 0, sw, sh);
    cap.add([await canvasJpeg(c, 0.9)]);
    setFlash(true);
    setTimeout(() => setFlash(false), 150);
  };

  const shown = cap.pages[cap.active];
  return (
    <Dialog icon="camera" iconTone="violet" title={t('dmCameraTitle')} subtitle={target.owner?.name ?? target.name} width={1080} height={CAPTURE_HEIGHT()} className="im-dialog fm-cap-dialog" onClose={() => !cap.saving && onClose()} closeOnOverlay={false}
      onKeyDown={(e) => { if (e.key === ' ' && !(e.target as HTMLElement).closest('input, textarea, select, button')) { e.preventDefault(); void take(); } }}
      footer={<>{target.owner && <SaveHint onePdf={cap.onePdf} />}<span className="grow" /><Button onClick={onClose} disabled={cap.saving}>{t('cancel')}</Button>
        <Button variant="primary" icon={cap.onePdf ? 'pdf' : 'save'} busy={cap.saving} disabled={cap.pages.length === 0} onClick={() => void cap.save()}>{cap.saveLabel}</Button></>}>
      <div className="fm-capture">
        <div className="col" style={{ gap: 10, flex: '1 1 auto', minWidth: 0 }}>
          <div className={`fm-live ${flash ? 'flash' : ''}`}>
            {error ? <div className="fm-live-msg"><Icon name="camera" size={34} /><span>{error}</span></div> : <video ref={video} autoPlay playsInline muted />}
            {!error && <span className="fm-livetag"><span className="dot" /> {t('dmLive')}</span>}
            {!error && crop && <div className="fm-guide" />}
            {viewing && shown && (
              <div className="fm-pageview">
                <span className="fm-livetag">{t('dmPage')} {cap.active + 1}</span>
                <img src={shown.url} alt="" className={`rot${shown.rotation}`} />
                <Button icon="camera" onClick={() => setViewing(false)}>{t('dmBackToCamera')}</Button>
              </div>
            )}
          </div>
          <div className="row" style={{ gap: 10, justifyContent: 'center' }}>
            <div style={{ width: 240 }}>
              <SelectField aria-label={t('dmCamera')} value={camera} onValue={(v) => { setCamera(v); s.update({ cameraId: v }); }}
                options={[{ value: '', label: t('dmDefaultCamera') }, ...cameras.map((c, i) => ({ value: c.deviceId, label: c.label || `${t('dmCamera')} ${i + 1}` }))]} />
            </div>
            <Button variant="primary" size="lg" icon="camera" shortcut={t('dmSpaceKey')} disabled={!!error} onClick={() => void take()}>{t('dmTakePhoto')}</Button>
            <Checkbox label={t('dmCropPage')} checked={crop} onValue={setCrop} />
          </div>
        </div>
        <div className="col fm-side" style={{ gap: 12 }}>
          <div className="pane-title" style={{ padding: 0 }}>{t('dmPagesTitle')} ({cap.pages.length})</div>
          {cap.pages.length === 0 ? <div className="muted small">{t('dmNoPagesYet')}</div> : (
            <PagesStrip pages={cap.pages} active={cap.active} onPick={(i) => { cap.setActive(i); setViewing(true); }} onRotate={cap.rotate} onRemove={cap.remove} addLabel={t('dmAddPage')} onAdd={() => void take()} />
          )}
          {target.owner && <CapturedMeta owner={target.owner.owner} cap={cap} />}
        </div>
      </div>
    </Dialog>
  );
}

/* ---- Scanner ------------------------------------------------------------- */

export function ScanDialog({ onClose, ...target }: CaptureTarget & { onClose: () => void }) {
  const { t } = useI18n();
  const s = useSettings();
  const cap = useCaptured(target, onClose);
  const [scanners, setScanners] = useState<Scanner[] | null>(null);
  const [scanner, setScanner] = useState(s.scannerId);
  const [bothSides, setBothSides] = useState(false);
  const [scanning, setScanning] = useState(false);
  const [error, setError] = useState('');

  const find = useCallback(() => {
    setScanners(null);
    setError('');
    listScanners()
      .then((list) => {
        setScanners(list);
        if (!list.some((x) => x.id === scanner)) setScanner(list[0]?.id ?? '');
      })
      .catch((e) => { setScanners([]); setError(String(e)); });
  }, [scanner]);
  useEffect(() => { if (canScan) find(); else setScanners([]); }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const scan = async () => {
    setScanning(true);
    setError('');
    try {
      s.update({ scannerId: scanner });
      const pages = await scanPages({ scannerId: scanner, source: s.scanSource, color: s.scanColor, dpi: s.scanDpi, bothSides: s.scanSource === 'feeder' && bothSides });
      cap.add(pages);
    } catch (e) {
      setError(String(e));
    } finally {
      setScanning(false);
    }
  };

  const shown = cap.pages[cap.active];
  return (
    <Dialog icon="scanner" iconTone="green" title={t('dmScanTitle')} subtitle={target.owner?.name ?? target.name} width={1080} height={CAPTURE_HEIGHT()} className="im-dialog fm-cap-dialog" onClose={() => !cap.saving && !scanning && onClose()} closeOnOverlay={false}
      footer={<>{target.owner && <SaveHint onePdf={cap.onePdf} />}<span className="grow" /><Button onClick={onClose} disabled={cap.saving || scanning}>{t('cancel')}</Button>
        <Button variant="primary" icon={cap.onePdf ? 'pdf' : 'save'} busy={cap.saving} disabled={cap.pages.length === 0 || scanning} onClick={() => void cap.save()}>{cap.saveLabel}</Button></>}>
      <div className="fm-capture">
        <div className="col fm-scanset" style={{ gap: 12 }}>
          {!canScan ? <p className="small c-amber" style={{ margin: 0 }}>{t('dmScanDesktopOnly')}</p> : scanners === null ? <div className="row small muted" style={{ gap: 8 }}><Spinner size={14} />{t('dmFindingScanners')}</div> : (
            <SelectField label={t('dmScanner')} value={scanner} onValue={setScanner}
              options={scanners.length ? scanners.map((x) => ({ value: x.id, label: x.name })) : [{ value: '', label: t('dmNoScanner') }]} />
          )}
          {canScan && scanners !== null && <button type="button" className="link-btn small" style={{ alignSelf: 'flex-start' }} onClick={find}>{t('dmFindAgain')}</button>}
          <div className="field"><label>{t('dmSource')}</label>
            <Segmented value={s.scanSource} onValue={(v) => s.update({ scanSource: v })} options={[{ value: 'feeder', label: t('dmFeeder') }, { value: 'glass', label: t('dmGlass') }]} /></div>
          <div className="field"><label>{t('dmColour')}</label>
            <Segmented value={s.scanColor} onValue={(v) => s.update({ scanColor: v })} options={[{ value: 'color', label: t('dmColourColour') }, { value: 'gray', label: t('dmColourGrey') }, { value: 'bw', label: t('dmColourBw') }]} /></div>
          <SelectField label={t('dmResolution')} value={String(s.scanDpi)} onValue={(v) => s.update({ scanDpi: Number(v) })} options={SCAN_DPIS.map((d) => ({ value: String(d), label: `${d} dpi` }))} />
          {s.scanSource === 'feeder' && <Checkbox label={t('dmBothSides')} checked={bothSides} onValue={setBothSides} />}
          <Button variant="primary" size="lg" icon="scanner" busy={scanning} disabled={!canScan || !scanner} onClick={() => void scan()}>{cap.pages.length ? t('dmScanMore') : t('dmScan')}</Button>
          <span className="muted small">{s.scanSource === 'feeder' ? t('dmFeederHint') : t('dmGlassHint')}</span>
          {error && <span className="small c-red">{error}</span>}
        </div>
        <div className="col" style={{ gap: 10, flex: '1 1 auto', minWidth: 0 }}>
          <div className="fm-live paper">
            {shown ? <img src={shown.url} alt="" className={`rot${shown.rotation}`} /> : scanning ? <div className="fm-live-msg"><Spinner size={28} /><span>{t('dmScanning')}</span></div> : <div className="fm-live-msg dark"><Icon name="scanner" size={34} /><span>{t('dmScanEmpty')}</span></div>}
          </div>
        </div>
        <div className="col fm-side" style={{ gap: 12 }}>
          <div className="pane-title" style={{ padding: 0 }}>{t('dmPagesTitle')} ({cap.pages.length})</div>
          {cap.pages.length === 0 ? <div className="muted small">{t('dmNoPagesYet')}</div> : (
            <PagesStrip pages={cap.pages} active={cap.active} onPick={cap.setActive} onRotate={cap.rotate} onRemove={cap.remove} addLabel={t('dmScanMore')} onAdd={canScan && scanner && !scanning ? () => void scan() : undefined} />
          )}
          {target.owner && <CapturedMeta owner={target.owner.owner} cap={cap} />}
        </div>
      </div>
    </Dialog>
  );
}
