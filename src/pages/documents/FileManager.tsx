import { copyText } from '../../lib/clipboard';
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { ApiError, api } from '../../lib/api';
import { useAuth } from '../../lib/auth';
import { useI18n } from '../../lib/i18n';
import { useLookups } from '../../lib/lookups';
import type { DocumentRow } from '../../lib/types';
import { Button, DateField, Checkbox, Chip, Empty, Segmented, Spinner, TextArea, TextField } from '../../ui/controls';
import { Icon, type IconName } from '../../ui/Icon';
import { Dialog, Menu, useMenu, useToast, type MenuItem, MessageBox } from '../../ui/popups';
import { CameraDialog, ScanDialog, UploadDialog, TypePicker } from './Capture';
import { DocTypesDialog } from './DocTypesDialog';
import { CheckS3Dialog } from './CheckS3';
import { DeletedView, FolderBar, SetTypeDialog, deletedKey, looseKey, useDeletedDocs, useFolderCheck } from './DocTools';
import { ImageViewer } from './ImageViewer';
import { ImageEditor } from './ImageEditor';
import {
  docIcon, downloadUrl, fileType, isImage, isPdf, joinToPdf, openDoc, restoreOriginal, ownerFolder, printDocs, saveDoc, saveDocs, sizeText,
  uploadOne, useDocs, useRefreshDocs, docPermission, type OwnerRef,
} from './docs';

/**
 * The files of a bureau, engineer or supervision project: a Documents
 * section inside their dialog, and a big file manager window with types,
 * years, a preview pane and actions on several files at once.
 */

/** Document types that fit an owner (a type with no owner fits all). */
export function useDocTypes(owner: OwnerRef['owner']) {
  const lookups = useLookups();
  const all = lookups.list('document-categories');
  return { all, forOwner: all.filter((c) => !c.applies_to || c.applies_to === owner) };
}

type Pending = null | 'upload' | 'camera' | 'scan' | 'types' | 's3' | { settype: DocumentRow[] } | { edit: DocumentRow } | { remove: DocumentRow[] } | { join: DocumentRow[] } | { view: number[]; id: number } | { image: DocumentRow; back?: { view: number[]; id: number } } | { restore: DocumentRow };

/** Everything the screens do with documents, plus the dialogs they open. */
function useDocActions(ref: OwnerRef, opts: { onPhoto?: () => void; typeName?: (d: DocumentRow) => string } = {}) {
  const { t } = useI18n();
  const { can } = useAuth();
  const toast = useToast();
  const refresh = useRefreshDocs();
  const queryClient = useQueryClient();
  const menu = useMenu();
  const [pending, setPending] = useState<Pending>(null);
  const [dropped, setDropped] = useState<File[]>([]);
  const docs = useDocs(ref).data?.data ?? [];
  const fail = (e: unknown) => toast(e instanceof ApiError ? e.message : e instanceof Error && e.message ? `${t('error')}: ${e.message}` : t('error'), 'bad');
  const run = (f: () => Promise<unknown>) => () => { f().catch(fail); };

  const upload = can(docPermission(ref.owner, 'upload'));
  const remove = can(docPermission(ref.owner, 'delete'));
  const rotate = async (d: DocumentRow) => {
    await api.put(`/documents/${d.id}`, { rotation: (d.rotation + 90) % 360 });
    await refresh(ref);
  };
  const setPhoto = async (d: DocumentRow) => {
    await api.put(`/engineers/${ref.id}/photo`, { document_id: d.id });
    await queryClient.invalidateQueries({ queryKey: ['engineer', ref.id] });
    toast(t('dmPhotoSet'));
    opts.onPhoto?.();
  };
  const copyLink = async (d: DocumentRow) => {
    await copyText(await downloadUrl(d, 86400));
    toast(t('dmLinkCopied'));
  };
  const save = async (docs: DocumentRow[]) => {
    const done = docs.length === 1 ? await saveDoc(docs[0]) : await saveDocs(docs);
    if (done) toast(docs.length === 1 ? t('dmSaved') : `${docs.length} ${t('dmFilesSaved')}`);
  };

  /** Images and PDFs open in the app's own viewer, other files in their Windows app. */
  const show = (d: DocumentRow, list: DocumentRow[] = [d]) => {
    if (isImage(d) || isPdf(d)) setPending({ view: list.filter((x) => isImage(x) || isPdf(x)).map((x) => x.id), id: d.id });
    else run(() => openDoc(d))();
  };

  const menuFor = (e: React.MouseEvent, d: DocumentRow, selected: DocumentRow[] = [], list: DocumentRow[] = [d]) => {
    e.preventDefault();
    const many = selected.length > 1 && selected.some((x) => x.id === d.id) ? selected : null;
    const items: MenuItem[] = many ? [
      { label: `${t('dmSave')} (${many.length})`, icon: 'download', tone: 'green', onSelect: run(() => save(many)) },
      { label: `${t('dmPrint')} (${many.length})`, icon: 'print', tone: 'gray', onSelect: run(() => printDocs(many)) },
      { label: t('dmJoinPdf'), icon: 'pdf', tone: 'red', disabled: !upload, onSelect: () => setPending({ join: many }) },
      { label: `${t('stTitle')} (${many.length})`, icon: 'tag', tone: 'violet', disabled: !upload, onSelect: () => setPending({ settype: many }) },
      { separator: true },
      { label: `${t('delete')} (${many.length})`, icon: 'trash', danger: true, disabled: !remove, onSelect: () => setPending({ remove: many }) },
    ] : [
      { label: t('open'), icon: 'eye', shortcut: 'Enter', onSelect: () => show(d, list) },
      { label: t('dmSave'), icon: 'download', tone: 'green', onSelect: run(() => save([d])) },
      { label: t('dmPrint'), icon: 'print', tone: 'gray', onSelect: run(() => printDocs([d])) },
      { separator: true },
      { label: t('ivDetails'), icon: 'info', shortcut: 'F2', disabled: !upload, onSelect: () => setPending({ edit: d }) },
      ...(isImage(d) ? [{ label: t('ivEditImage'), icon: 'crop' as IconName, tone: 'violet' as const, disabled: !upload, onSelect: () => setPending({ image: d }) }] : []),
      ...(d.has_original ? [{ label: t('ieRestore'), icon: 'undo' as IconName, tone: 'gray' as const, disabled: !upload, onSelect: () => setPending({ restore: d }) }] : []),
      { label: t('dmRotate'), icon: 'rotate', tone: 'violet', disabled: !upload || !isImage(d), onSelect: run(() => rotate(d)) },
      ...(ref.owner === 'engineer' ? [{ label: t('dmSetPhoto'), icon: 'user' as IconName, tone: 'violet' as const, disabled: !can('engineers.edit') || !upload || !isImage(d), onSelect: run(() => setPhoto(d)) }] : []),
      { label: t('dmCopyLink'), icon: 'link', tone: 'gray', onSelect: run(() => copyLink(d)) },
      { separator: true },
      { label: t('delete'), icon: 'trash', danger: true, shortcut: 'Del', disabled: !remove, onSelect: () => setPending({ remove: [d] }) },
    ];
    menu.open({ x: e.clientX, y: e.clientY, head: many ? `${many.length} ${t('dmSelected')}` : d.title || d.original_name, items });
  };

  const dialogs = (
    <>
      <Menu state={menu.state} onClose={menu.close} />
      {pending === 'upload' && <UploadDialog owner={ref} files={dropped} onClose={() => { setPending(null); setDropped([]); }} />}
      {pending === 'camera' && <CameraDialog owner={ref} onClose={() => setPending(null)} />}
      {pending === 'scan' && <ScanDialog owner={ref} onClose={() => setPending(null)} />}
      {pending === 'types' && <DocTypesDialog onClose={() => setPending(null)} />}
      {pending === 's3' && <CheckS3Dialog owner={ref} canDelete={remove} onClose={() => setPending(null)} />}
      {pending && typeof pending === 'object' && 'settype' in pending && <SetTypeDialog owner={ref} docs={pending.settype} onClose={() => setPending(null)} />}
      {pending && typeof pending === 'object' && 'edit' in pending && <EditDialog owner={ref} d={pending.edit} onClose={() => setPending(null)} />}
      {pending && typeof pending === 'object' && 'remove' in pending && <DeleteDialog owner={ref} docs={pending.remove} onClose={() => setPending(null)} />}
      {pending && typeof pending === 'object' && 'view' in pending && (
        <ImageViewer docs={pending.view.map((id) => docs.find((x) => x.id === id)).filter((x): x is DocumentRow => !!x)} startId={pending.id}
          typeName={opts.typeName ?? (() => '')} canEdit={upload} onClose={() => setPending(null)}
          onSave={(d) => run(() => save([d]))()} onPrint={(d) => run(() => printDocs([d]))()}
          onEdit={(d) => setPending({ image: d, back: { view: pending.view, id: d.id } })} onDetails={(d) => setPending({ edit: d })}
          onRestore={(d) => setPending({ restore: d })} />
      )}
      {pending && typeof pending === 'object' && 'image' in pending && (
        <ImageEditor d={pending.image} onClose={() => setPending(pending.back ?? null)}
          onSaved={async (copy) => { await refresh(ref); toast(copy ? t('ieSavedCopy') : t('ieSaved')); setPending(pending.back && !copy ? pending.back : null); }} />
      )}
      {pending && typeof pending === 'object' && 'restore' in pending && <RestoreDialog owner={ref} d={pending.restore} onClose={() => setPending(null)} />}
      {pending && typeof pending === 'object' && 'join' in pending && <JoinDialog owner={ref} docs={pending.join} onClose={() => setPending(null)} />}
    </>
  );

  return {
    can: { upload, delete: remove, types: can('lists.document-types') },
    menuFor, dialogs, run, save, rotate, show,
    open: (p: Exclude<Pending, null>) => setPending(p),
    drop: (files: File[]) => { if (upload && files.length) { setDropped(files); setPending('upload'); } },
  };
}

/** Files dropped from Windows Explorer onto an area. */
function useDropZone(onFiles: (files: File[]) => void) {
  const [over, setOver] = useState(false);
  return {
    over,
    props: {
      onDragOver: (e: React.DragEvent) => { if (e.dataTransfer.types.includes('Files')) { e.preventDefault(); setOver(true); } },
      onDragLeave: (e: React.DragEvent) => { if (!e.currentTarget.contains(e.relatedTarget as Node)) setOver(false); },
      onDrop: (e: React.DragEvent) => { e.preventDefault(); setOver(false); onFiles(Array.from(e.dataTransfer.files)); },
    },
  };
}

/* ---- Thumbnail card ------------------------------------------------------ */

/**
 * The small thumbnail (about 20 KB) when the document has one; else the file
 * itself for an image, or an icon. `full` always shows the whole image.
 */
export function DocPreviewImage({ d, className, full }: { d: DocumentRow; className?: string; full?: boolean }) {
  const [broken, setBroken] = useState(false);
  const ic = docIcon(d);
  const src = full ? (isImage(d) ? d.view_url : null) : d.thumb_url ?? (isImage(d) ? d.view_url : null);
  useEffect(() => setBroken(false), [src]);
  if (!src || broken) return <Icon name={ic.icon} size={40} className={ic.tone} />;
  return <img src={src} loading="lazy" alt="" className={`${className ?? ''} rot${d.rotation}`} onError={() => setBroken(true)} draggable={false} />;
}

function Thumb({ d, typeName, selected, checked, small, onClick, onOpen, onMenu, onCheck }: {
  d: DocumentRow; typeName: string; selected?: boolean; checked?: boolean; small?: boolean;
  onClick: (e: React.MouseEvent) => void; onOpen: () => void; onMenu: (e: React.MouseEvent) => void; onCheck?: () => void;
}) {
  const { t } = useI18n();
  return (
    <div className={`fm-card ${selected ? 'on' : ''} ${checked ? 'checked' : ''} ${small ? 'small' : ''}`} onClick={onClick} onDoubleClick={onOpen} onContextMenu={onMenu}
      title={d.title ? `${d.title}\n${d.original_name}` : d.original_name} role="button" tabIndex={-1}>
      <div className="fm-thumb">
        <DocPreviewImage d={d} />
        {onCheck && (
          <span className={`fm-check ${checked ? 'on' : ''}`} role="checkbox" aria-checked={!!checked} onClick={(e) => { e.stopPropagation(); onCheck(); }}>{checked && <Icon name="check" size={13} />}</span>
        )}
        {isPdf(d) && <span className="fm-badge">PDF{d.page_count ? ` · ${d.page_count}` : ''}</span>}
        {!isPdf(d) && !isImage(d) && <span className="fm-badge gray">{fileType(d)}</span>}
      </div>
      <div className="fm-meta">
        <span className="fm-title">{d.title || d.original_name}</span>
        <span className="muted small row" style={{ gap: 6, justifyContent: 'space-between' }}>
          <span className="ltr nowrap">{d.created_at.slice(0, 10)}</span>
          {typeName && !small ? <span className="fm-cat">{typeName}</span> : !small ? <span className="muted small">{t('dmNoType')}</span> : null}
        </span>
      </div>
    </div>
  );
}

/** Colour of a file type's label, as Windows and Office show them. */
function typeColour(ext: string): string {
  if (ext === 'PDF') return '#d93025';
  if (['JPG', 'JPEG', 'PNG', 'GIF', 'BMP', 'WEBP', 'TIF', 'TIFF', 'HEIC'].includes(ext)) return '#1e88e5';
  if (['DOC', 'DOCX', 'RTF', 'ODT'].includes(ext)) return '#2b579a';
  if (['XLS', 'XLSX', 'CSV', 'ODS'].includes(ext)) return '#217346';
  if (['PPT', 'PPTX'].includes(ext)) return '#c43e1c';
  if (['ZIP', 'RAR', '7Z'].includes(ext)) return '#8d6e63';
  if (['DWG', 'DXF'].includes(ext)) return '#7b1fa2';
  return '#6b7785';
}

/** A big file icon: a sheet with a folded corner and the file type on a coloured label. */
export function FileTypeIcon({ name, size = 64 }: { name: string; size?: number }) {
  const ext = (name.includes('.') ? name.split('.').pop() ?? '' : '').toUpperCase().slice(0, 4) || 'FILE';
  const colour = typeColour(ext);
  return (
    <svg width={size} height={size} viewBox="0 0 64 64" aria-hidden="true" className="ft-icon">
      <path d="M14 4h26l12 12v42a2 2 0 0 1-2 2H14a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2z" fill="#fff" stroke="#c3cad3" strokeWidth="1.5" />
      <path d="M40 4v10a2 2 0 0 0 2 2h10" fill="#eef1f5" stroke="#c3cad3" strokeWidth="1.5" />
      <path d="M19 24h22M19 29h26M19 34h18" stroke="#dfe3e8" strokeWidth="2" strokeLinecap="round" />
      <rect x="6" y="38" width={ext.length > 3 ? 40 : 34} height="15" rx="2.5" fill={colour} />
      <text x={(ext.length > 3 ? 40 : 34) / 2 + 6} y="49.2" textAnchor="middle" fontSize="10" fontWeight="700" fill="#fff" fontFamily="Segoe UI, Arial, sans-serif" letterSpacing=".3">{ext}</text>
    </svg>
  );
}

/**
 * Large icons, as in Windows Explorer: the file type's icon (never a picture
 * of the file) with the name under it, no card.
 */
function IconTile({ d, selected, checked, onClick, onOpen, onMenu }: {
  d: DocumentRow; selected?: boolean; checked?: boolean;
  onClick: (e: React.MouseEvent) => void; onOpen: () => void; onMenu: (e: React.MouseEvent) => void;
}) {
  return (
    <div className={`fm-icon ${selected ? 'on' : ''} ${checked ? 'checked' : ''}`} onClick={onClick} onDoubleClick={onOpen} onContextMenu={onMenu}
      title={d.title ? `${d.title}\n${d.original_name}` : d.original_name} role="button" tabIndex={-1}>
      <span className="fm-icon-art"><FileTypeIcon name={d.original_name} /></span>
      <span className="fm-icon-name">{d.title || d.original_name}</span>
    </div>
  );
}

/** Click selects one; Ctrl+click adds or removes; Shift+click selects a range. */
function useSelection(rows: DocumentRow[]) {
  const [current, setCurrent] = useState<number | null>(null);
  const [checked, setChecked] = useState<number[]>([]);
  const ids = rows.map((d) => d.id);
  useEffect(() => {
    // Forget what was filtered away.
    setChecked((c) => c.filter((id) => ids.includes(id)));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ids.join(',')]);
  const click = (e: React.MouseEvent, d: DocumentRow) => {
    if (e.ctrlKey || e.metaKey) {
      setChecked((c) => (c.includes(d.id) ? c.filter((x) => x !== d.id) : [...c, d.id]));
    } else if (e.shiftKey && current !== null) {
      const a = ids.indexOf(current); const b = ids.indexOf(d.id);
      setChecked(ids.slice(Math.min(a, b), Math.max(a, b) + 1));
    } else setChecked([]);
    setCurrent(d.id);
  };
  const toggle = (id: number) => setChecked((c) => (c.includes(id) ? c.filter((x) => x !== id) : [...c, id]));
  const selected = rows.filter((d) => checked.includes(d.id));
  return { current, setCurrent, checked, setChecked, click, toggle, selected };
}

/* ---- The Documents section inside a bureau / engineer / project dialog --- */

export function DocumentsSection({ owner }: { owner: OwnerRef }) {
  const { t, number, name } = useI18n();
  const data = useDocs(owner);
  const types = useDocTypes(owner.owner);
  const actions = useDocActions(owner, { typeName: (d) => name(types.all.find((c) => c.id === d.category_id)) });
  const [q, setQ] = useState('');
  const [manager, setManager] = useState(false);
  const all = data.data?.data ?? [];
  const rows = useMemo(() => filterDocs(all, q), [all, q]);
  const sel = useSelection(rows);
  const drop = useDropZone(actions.drop);
  const typeName = (d: DocumentRow) => name(types.all.find((c) => c.id === d.category_id));

  return (
    <div className={`fm-section ${drop.over ? 'dropping' : ''}`} {...drop.props}>
      <div className="row" style={{ gap: 8, marginBottom: 6 }}>
        <Button icon="upload" variant="primary" disabled={!actions.can.upload} onClick={() => actions.open('upload')}>{t('dmUpload')}</Button>
        <Button icon="camera" disabled={!actions.can.upload} onClick={() => actions.open('camera')}>{t('dmCamera')}</Button>
        <Button icon="scanner" disabled={!actions.can.upload} onClick={() => actions.open('scan')}>{t('dmScan')}</Button>
        <span className="grow" />
        <div className="search" style={{ flex: '0 1 220px', minWidth: 120 }}><Icon name="search" size={15} /><input className="input" value={q} onChange={(e) => setQ(e.target.value)} placeholder={t('search')} /></div>
        <span className="muted small nowrap">{number(rows.length)} {t('filesWord')}</span>
        <Button icon="folder" onClick={() => setManager(true)}>{t('dmFileManager')}</Button>
      </div>
      {actions.can.upload && <div className="fm-drop-hint muted small"><Icon name="upload" size={14} /> {t('dmDragHere')}</div>}
      {data.isLoading ? <Spinner /> : data.error ? <Empty>{data.error.message}</Empty> : rows.length === 0 ? <Empty>{t('noDocuments')}</Empty> : (
        <div className="fm-grid small">
          {rows.map((d) => (
            <Thumb key={d.id} d={d} small typeName={typeName(d)} selected={sel.current === d.id} checked={sel.checked.includes(d.id)}
              onClick={(e) => sel.click(e, d)} onOpen={() => actions.show(d, rows)}
              onMenu={(e) => { if (!sel.checked.includes(d.id)) sel.click(e, d); actions.menuFor(e, d, sel.selected, rows); }} />
          ))}
        </div>
      )}
      {drop.over && <div className="fm-drop-cover"><Icon name="upload" size={34} /><b>{t('dmDropToUpload')}</b></div>}
      {actions.dialogs}
      {manager && <FileManagerDialog owner={owner} onClose={() => setManager(false)} />}
    </div>
  );
}

function filterDocs(all: DocumentRow[], q: string): DocumentRow[] {
  const words = q.trim().toLowerCase().split(/\s+/).filter(Boolean);
  if (!words.length) return all;
  return all.filter((d) => {
    const text = `${d.title ?? ''} ${d.original_name} ${d.note ?? ''}`.toLowerCase();
    return words.every((w) => text.includes(w));
  });
}

/* ---- The big file manager ------------------------------------------------ */

export function FileManagerDialog({ owner, onClose }: { owner: OwnerRef; onClose: () => void }) {
  const { t, number, name } = useI18n();
  const data = useDocs(owner);
  const types = useDocTypes(owner.owner);
  const actions = useDocActions(owner, { typeName: (d) => name(types.all.find((c) => c.id === d.category_id)) });
  const all = data.data?.data ?? [];
  const [type, setType] = useState<number | 'all' | 'none' | 'deleted'>('all');
  const folderCheck = useFolderCheck(owner, actions.can.upload);
  const deleted = useDeletedDocs(owner, actions.can.delete);
  const deletedCount = deleted.data?.length ?? 0;
  const [year, setYear] = useState<string>('all');
  const [q, setQ] = useState('');
  const [view, setView] = useState<'large' | 'grid' | 'list'>(() => { const v = localStorage.getItem('keu.files.view'); return v === 'list' || v === 'large' ? v : 'grid'; });
  const drop = useDropZone(actions.drop);
  useEffect(() => localStorage.setItem('keu.files.view', view), [view]);

  const years = useMemo(() => {
    const m = new Map<string, number>();
    all.forEach((d) => m.set(d.created_at.slice(0, 4), (m.get(d.created_at.slice(0, 4)) ?? 0) + 1));
    return [...m.entries()].sort((a, b) => b[0].localeCompare(a[0]));
  }, [all]);
  const counts = useMemo(() => {
    const m = new Map<number | 'none', number>();
    all.forEach((d) => { const k = d.category_id ?? 'none'; m.set(k, (m.get(k) ?? 0) + 1); });
    return m;
  }, [all]);
  const usedTypes = types.all.filter((c) => counts.get(c.id));

  const rows = useMemo(() => filterDocs(all.filter((d) => (type === 'all' || (d.category_id ?? 'none') === type) && (year === 'all' || d.created_at.startsWith(year))), q), [all, type, year, q]);
  const sel = useSelection(rows);
  const current = rows.find((d) => d.id === sel.current) ?? rows[0];
  const typeName = (d: DocumentRow) => name(types.all.find((c) => c.id === d.category_id));
  const ownerWord = owner.owner === 'bureau' ? t('bureauNo') : owner.owner === 'engineer' ? t('keuId') : t('dmProjectNo');

  // Keys: Enter opens, Delete deletes, F2 edits, arrows move in the grid.
  const onKeyDown = (e: React.KeyboardEvent) => {
    if ((e.target as HTMLElement).closest('input, textarea, select') || !current) return;
    if (e.key === 'Enter') { e.preventDefault(); actions.show(current, rows); }
    else if (e.key === 'Delete' && actions.can.delete) { e.preventDefault(); actions.open({ remove: sel.selected.length > 1 ? sel.selected : [current] }); }
    else if (e.key === 'F2' && actions.can.upload) { e.preventDefault(); actions.open({ edit: current }); }
    else if (['ArrowRight', 'ArrowLeft', 'ArrowDown', 'ArrowUp'].includes(e.key)) {
      e.preventDefault();
      const i = rows.indexOf(current);
      const cols = view !== 'list' ? Math.max(1, Math.floor((gridRef.current?.clientWidth ?? 600) / (view === 'large' ? 116 : 162))) : 1;
      const rtl = document.documentElement.dir === 'rtl';
      const step = e.key === 'ArrowDown' ? cols : e.key === 'ArrowUp' ? -cols : (e.key === 'ArrowRight') !== rtl ? 1 : -1;
      const next = rows[Math.min(rows.length - 1, Math.max(0, i + step))];
      if (next) { sel.setCurrent(next.id); sel.setChecked([]); }
    }
  };
  const gridRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    gridRef.current?.querySelector('.fm-card.on, tr.sel')?.scrollIntoView({ block: 'nearest' });
  }, [current?.id]);

  return (
    <Dialog bare modeless width={Math.min(1360, window.innerWidth - 80)} height={Math.min(860, window.innerHeight - 100)} icon="folder" iconTone="blue" onKeyDown={onKeyDown}
      title={`${t('documents')} · ${owner.name}`}
      subtitle={<span className="row" style={{ gap: 8 }}>{ownerWord} {owner.no} <span className="muted ltr small">{ownerFolder(owner)}</span></span>}
      onClose={onClose}
      footer={<>
        {sel.selected.length > 1 && (
          <span className="row small" style={{ gap: 8 }}>
            <Chip tone="info">{number(sel.selected.length)} {t('dmSelected')}</Chip>
            <Button size="sm" icon="download" onClick={actions.run(() => actions.save(sel.selected))}>{t('dmSave')}</Button>
            <Button size="sm" icon="pdf" disabled={!actions.can.upload} onClick={() => actions.open({ join: sel.selected })}>{t('dmJoinPdf')}</Button>
            <Button size="sm" icon="tag" disabled={!actions.can.upload} onClick={() => actions.open({ settype: sel.selected })}>{t('stTitle')}</Button>
            <Button size="sm" icon="trash" disabled={!actions.can.delete} onClick={() => actions.open({ remove: sel.selected })}>{t('delete')}</Button>
            <Button size="sm" onClick={() => sel.setChecked([])}>{t('dmClearSelection')}</Button>
          </span>
        )}
        <span className="grow" />
        <span className="muted small">{t('dmSelectHint')}</span>
        <Button onClick={onClose}>{t('close')}</Button>
      </>}
    >
      <div className={`fm-wrap ${drop.over ? 'dropping' : ''}`} {...drop.props}>
        <nav className="side-nav fm-nav">
          <div className="pane-title">{t('dmDocType')}</div>
          <NavBtn icon="folder" label={t('dmAllFiles')} count={all.length} on={type === 'all'} onClick={() => setType('all')} />
          {usedTypes.map((c) => <NavBtn key={c.id} icon="tag" label={name(c)} count={counts.get(c.id) ?? 0} on={type === c.id} onClick={() => setType(c.id)} />)}
          {counts.get('none') ? <NavBtn icon="doc" label={t('dmNoType')} count={counts.get('none') ?? 0} on={type === 'none'} onClick={() => setType('none')} /> : null}
          {actions.can.delete && deletedCount > 0 && <NavBtn icon="trash" label={t('dlTitle')} count={deletedCount} on={type === 'deleted'} onClick={() => setType('deleted')} />}
          {actions.can.types && <button type="button" className="fm-link" onClick={() => actions.open('types')}><Icon name="gear" size={14} />{t('dmManageTypes')}</button>}
          {actions.can.upload && owner.owner !== 'project' && <button type="button" className="fm-link" onClick={() => actions.open('s3')}><Icon name="search" size={14} />{t('dmCheckS3')}</button>}
          <div className="nav-sep" />
          <div className="pane-title">{t('dmYear')}</div>
          <NavBtn icon="calendar" label={t('dmAllYears')} count={all.length} on={year === 'all'} onClick={() => setYear('all')} />
          {years.map(([y, n]) => <NavBtn key={y} icon="calendar" label={y} count={n} on={year === y} onClick={() => setYear(y)} />)}
        </nav>

        <div className="fm-main">
          <div className="row fm-toolbar">
            <Button icon="upload" variant="primary" disabled={!actions.can.upload} onClick={() => actions.open('upload')}>{t('dmUpload')}</Button>
            <Button icon="camera" disabled={!actions.can.upload} onClick={() => actions.open('camera')}>{t('dmCamera')}</Button>
            <Button icon="scanner" disabled={!actions.can.upload} onClick={() => actions.open('scan')}>{t('dmScan')}</Button>
            <span className="grow" />
            <div className="search" style={{ flex: "0 1 300px", minWidth: 170, marginInlineStart: 24 }}><Icon name="search" size={15} /><input className="input" value={q} onChange={(e) => setQ(e.target.value)} placeholder={t('dmSearchHint')} /></div>
            <Segmented value={view} onValue={setView} label={t('dmView')} options={[{ value: 'large', label: <Icon name="grid" size={15} title={t('dmLarge')} /> }, { value: 'grid', label: <Icon name="image" size={15} title={t('dmGrid')} /> }, { value: 'list', label: <Icon name="list" size={15} title={t('dmList')} /> }]} />
            <span className="muted small nowrap">{number(type === 'deleted' ? deletedCount : rows.length)} {t('filesWord')}</span>
          </div>
          {type !== 'deleted' && <FolderBar check={folderCheck} onShow={() => actions.open('s3')} />}
          {type === 'deleted' ? <div className="fm-scroll" style={{ display: 'flex', flexDirection: 'column' }}><DeletedView owner={owner} typeName={typeName} /></div> : (
          <div ref={gridRef} className="fm-scroll">
            {data.isLoading ? <Spinner /> : data.error ? <Empty>{data.error.message}</Empty> : rows.length === 0 ? <Empty>{t('noDocuments')}</Empty> : view !== 'list' ? (
              <div className={view === 'large' ? 'fm-icons' : 'fm-grid'}>
                {rows.map((d) => view === 'large' ? (
                  <IconTile key={d.id} d={d} selected={current?.id === d.id} checked={sel.checked.includes(d.id)}
                    onClick={(e) => sel.click(e, d)} onOpen={() => actions.show(d, rows)}
                    onMenu={(e) => { if (!sel.checked.includes(d.id)) sel.click(e, d); actions.menuFor(e, d, sel.selected, rows); }} />
                ) : (
                  <Thumb key={d.id} d={d} typeName={typeName(d)} selected={current?.id === d.id} checked={sel.checked.includes(d.id)} onCheck={() => sel.toggle(d.id)}
                    onClick={(e) => sel.click(e, d)} onOpen={() => actions.show(d, rows)}
                    onMenu={(e) => { if (!sel.checked.includes(d.id)) sel.click(e, d); actions.menuFor(e, d, sel.selected, rows); }} />
                ))}
              </div>
            ) : (
              <table className="table fm-table">
                <thead><tr><th style={{ width: 30 }} /><th style={{ width: 30 }} /><th>{t('dmTitle')}</th><th>{t('dmDocType')}</th><th>{t('note')}</th><th>{t('dmDate')}</th><th>{t('dmSize')}</th></tr></thead>
                <tbody>
                  {rows.map((d) => {
                    const ic = docIcon(d);
                    return (
                      <tr key={d.id} className={`${current?.id === d.id ? 'sel' : ''} ${sel.checked.includes(d.id) ? 'checked' : ''}`} onClick={(e) => sel.click(e, d)} onDoubleClick={() => actions.show(d, rows)}
                        onContextMenu={(e) => { if (!sel.checked.includes(d.id)) sel.click(e, d); actions.menuFor(e, d, sel.selected, rows); }}>
                        <td onClick={(e) => { e.stopPropagation(); sel.toggle(d.id); }}><input type="checkbox" readOnly checked={sel.checked.includes(d.id)} /></td>
                        <td><Icon name={ic.icon} className={ic.tone} /></td>
                        <td>{d.title || d.original_name}</td>
                        <td>{typeName(d) || <span className="muted">—</span>}</td>
                        <td className="muted ellipsis" style={{ maxWidth: 220 }}>{d.note ?? ''}</td>
                        <td className="ltr nowrap">{d.created_at.slice(0, 16)}</td>
                        <td className="ltr muted nowrap">{sizeText(d.size_bytes)}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            )}
          </div>
          )}
        </div>

        {current && type !== 'deleted' && <PreviewPane d={current} typeName={typeName(current)} actions={actions} />}
        {drop.over && <div className="fm-drop-cover"><Icon name="upload" size={34} /><b>{t('dmDropToUpload')}</b></div>}
      </div>
      {actions.dialogs}
    </Dialog>
  );
}

function NavBtn({ icon, label, count, on, onClick }: { icon: IconName; label: ReactNode; count: number; on: boolean; onClick: () => void }) {
  const { number } = useI18n();
  return (
    <button type="button" className={`nav-item ${on ? 'on' : ''}`} onClick={onClick}>
      <Icon name={icon} /><span className="grow ellipsis" style={{ textAlign: 'start' }}>{label}</span><span className="muted small">{number(count)}</span>
    </button>
  );
}

function PreviewPane({ d, typeName, actions }: { d: DocumentRow; typeName: string; actions: ReturnType<typeof useDocActions> }) {
  const { t } = useI18n();
  const [zoom, setZoom] = useState(1);
  useEffect(() => setZoom(1), [d.id]);
  const image = isImage(d);
  return (
    <aside className="fm-preview">
      <div className="fm-view">
        {image && d.view_url ? (
          <div className="fm-zoom" style={{ transform: `scale(${zoom})` }}><DocPreviewImage d={d} full /></div>
        ) : isPdf(d) && d.view_url ? (
          <iframe title={d.original_name} src={`${d.view_url}#toolbar=0&navpanes=0&view=FitH`} />
        ) : (
          <div className="col" style={{ alignItems: 'center', gap: 8 }}><DocPreviewImage d={d} /><span className="muted small">{t('dmNoPreview')}</span></div>
        )}
      </div>
      {image && (
        <div className="row fm-viewbar">
          <button type="button" className="icon-btn" title={t('dmZoomOut')} onClick={() => setZoom((z) => Math.max(0.5, z - 0.25))}><Icon name="zoomout" /></button>
          <span className="small ltr" style={{ width: 42, textAlign: 'center' }}>{Math.round(zoom * 100)}%</span>
          <button type="button" className="icon-btn" title={t('dmZoomIn')} onClick={() => setZoom((z) => Math.min(4, z + 0.25))}><Icon name="zoomin" /></button>
          <button type="button" className="icon-btn" title={t('dmRotate')} disabled={!actions.can.upload} onClick={actions.run(() => actions.rotate(d))}><Icon name="rotate" /></button>
          <span className="grow" />
          {d.rotation ? <span className="muted small">{t('dmTurned')} {d.rotation}°</span> : null}
        </div>
      )}
      <div className="fm-details">
        <div className="fm-dtitle">{d.title || d.original_name}</div>
        <dl>
          <dt>{t('dmDocType')}</dt><dd>{typeName ? <span className="fm-cat">{typeName}</span> : '—'}</dd>
          <dt>{t('note')}</dt><dd>{d.note ?? '—'}</dd>
          {(d.doc_no || d.doc_date) && <><dt>{t('dmDocNo')}</dt><dd><span className="ltr">{[d.doc_no, d.doc_date].filter(Boolean).join(' · ')}</span></dd></>}
          <dt>{t('dmFile')}</dt><dd className="small" dir="ltr" style={{ wordBreak: 'break-all', textAlign: 'start', unicodeBidi: 'plaintext' }}>{d.original_name}</dd>
          <dt>{t('dmUploaded')}</dt><dd><span className="ltr">{d.created_at.slice(0, 16)}</span> · {d.created_by_name ?? t('dmOldSystem')}</dd>
          {d.edited_at && <><dt>{t('ieEdited')}</dt><dd><span className="ltr">{d.edited_at.slice(0, 16)}</span> · {d.edited_by_name ?? ''}</dd></>}
          <dt>{t('dmSize')}</dt><dd className="ltr">{sizeText(d.size_bytes)} · {fileType(d)}{d.page_count ? ` · ${d.page_count} ${t('dmPages')}` : ''}</dd>
        </dl>
      </div>
      <div className="row fm-actions">
        <Button icon="eye" variant="primary" onClick={() => actions.show(d)}>{t('open')}</Button>
        <Button icon="download" onClick={actions.run(() => actions.save([d]))}>{t('dmSave')}</Button>
        <Button icon="print" onClick={actions.run(() => printDocs([d]))}>{t('dmPrint')}</Button>
        <Button icon="info" disabled={!actions.can.upload} onClick={() => actions.open({ edit: d })}>{t('ivDetails')}</Button>{isImage(d) && <Button icon="crop" disabled={!actions.can.upload} onClick={() => actions.open({ image: d })}>{t('ivEditImage')}</Button>}
      </div>
    </aside>
  );
}

/* ---- Edit, delete, join -------------------------------------------------- */

function RestoreDialog({ owner, d, onClose }: { owner: OwnerRef; d: DocumentRow; onClose: () => void }) {
  const { t } = useI18n();
  const toast = useToast();
  const refresh = useRefreshDocs();
  const [busy, setBusy] = useState(false);
  const go = async () => {
    setBusy(true);
    try {
      await restoreOriginal(d);
      await refresh(owner);
      toast(t('ieRestored'));
      onClose();
    } catch (e) {
      toast(e instanceof Error ? e.message : t('error'), 'bad');
      setBusy(false);
    }
  };
  return (
    <MessageBox kind="question" title={t('ieRestore')} width={460} onClose={onClose}
      buttons={[{ label: t('ieRestore'), onClick: go, primary: true, disabled: busy }, { label: t('cancel'), onClick: onClose }]}>
      <p>{t('ieRestoreAsk')}</p>
      <p className="muted small">{d.title || d.original_name}{d.edited_at ? ` · ${t('ieEdited')} ${d.edited_at.slice(0, 16)}` : ''}</p>
    </MessageBox>
  );
}

function EditDialog({ owner, d, onClose }: { owner: OwnerRef; d: DocumentRow; onClose: () => void }) {
  const { t } = useI18n();
  const toast = useToast();
  const refresh = useRefreshDocs();
  const [title, setTitle] = useState(d.title ?? '');
  const [type, setType] = useState(d.category_id ? String(d.category_id) : '');
  const [note, setNote] = useState(d.note ?? '');
  const [docNo, setDocNo] = useState(d.doc_no ?? '');
  const [docDate, setDocDate] = useState(d.doc_date ?? '');
  const [busy, setBusy] = useState(false);
  const save = async () => {
    setBusy(true);
    try {
      await api.put(`/documents/${d.id}`, { title: title || null, category_id: type ? Number(type) : null, note: note || null, doc_no: docNo.trim() || null, doc_date: docDate || null });
      await refresh(owner);
      toast(t('saved'));
      onClose();
    } catch (e) {
      toast(e instanceof ApiError ? e.message : t('error'), 'bad');
    } finally {
      setBusy(false);
    }
  };
  return (
    <Dialog icon="info" title={t('dmEditTitle')} subtitle={d.original_name} width={520} onClose={onClose} closeOnOverlay={false}
      onKeyDown={(e) => { if (e.key === 's' && e.ctrlKey) { e.preventDefault(); void save(); } }}
      footer={<><span className="grow" /><Button onClick={onClose}>{t('cancel')}</Button><Button variant="primary" icon="check" busy={busy} onClick={() => void save()}>{t('save')}</Button></>}>
      <div className="form-grid cols-1" style={{ padding: 0 }}>
        <TextField label={t('dmTitle')} value={title} onValue={setTitle} autoFocus maxLength={200} />
        <TypePicker owner={owner.owner} value={type} onValue={setType} />
        <div className="form-grid cols-2" style={{ padding: 0 }}>
          <TextField label={t('dmDocNo')} ltr value={docNo} onValue={setDocNo} maxLength={50} />
          <DateField label={t('dmDocDate')} value={docDate} onValue={setDocDate} />
        </div>
        <TextArea label={t('note')} value={note} onValue={setNote} rows={3} />
      </div>
    </Dialog>
  );
}

function DeleteDialog({ owner, docs, onClose }: { owner: OwnerRef; docs: DocumentRow[]; onClose: () => void }) {
  const { t, number } = useI18n();
  const toast = useToast();
  const refresh = useRefreshDocs();
  const [busy, setBusy] = useState(false);
  const [forGood, setForGood] = useState(false);
  const queryClient = useQueryClient();
  const remove = async () => {
    setBusy(true);
    try {
      for (const d of docs) {
        await api.delete(`/documents/${d.id}`);
        if (forGood) await api.delete(`/documents/${d.id}/purge`);
      }
      toast(forGood ? `${number(docs.length)} ${t('dlPurged')}` : docs.length === 1 ? t('deleted') : `${number(docs.length)} ${t('dmDeletedMany')}`);
      onClose();
    } catch (e) {
      toast(e instanceof ApiError ? e.message : t('error'), 'bad');
    } finally {
      setBusy(false);
      await Promise.all([refresh(owner), queryClient.invalidateQueries({ queryKey: deletedKey(owner) }), queryClient.invalidateQueries({ queryKey: looseKey(owner) })]);
    }
  };
  return (
    <MessageBox kind="warning" title={docs.length === 1 ? t('dmDeleteOne') : `${t('dmDeleteMany')} (${number(docs.length)})`} width={460} onClose={onClose}
      buttons={[{ label: t('delete'), onClick: () => void remove(), primary: true, busy: busy }, { label: t('cancel'), onClick: onClose, focus: true }]}>
      <p>{t('confirmDelete')}</p>
      <ul className="fm-dellist">{docs.slice(0, 6).map((d) => <li key={d.id}><b>{d.title || d.original_name}</b></li>)}{docs.length > 6 && <li className="muted">+{number(docs.length - 6)}</li>}</ul>
      <Checkbox label={<span className={forGood ? 'c-red' : ''}>{t('dmDeleteForGood')}</span>} checked={forGood} onValue={setForGood} />
      <p className="muted small">{forGood ? t('dlPurgeHint') : t('dmDeleteKeeps')}</p>
    </MessageBox>
  );
}

/** Join the selected files into one new PDF document (the files stay as they are). */
function JoinDialog({ owner, docs, onClose }: { owner: OwnerRef; docs: DocumentRow[]; onClose: () => void }) {
  const { t, number } = useI18n();
  const toast = useToast();
  const refresh = useRefreshDocs();
  const usable = docs.filter((d) => isImage(d) || isPdf(d));
  const [title, setTitle] = useState(usable[0]?.title ?? '');
  const [type, setType] = useState(usable[0]?.category_id ? String(usable[0].category_id) : '');
  const [busy, setBusy] = useState(false);
  // Oldest first: pages in the order they were added.
  const ordered = [...usable].sort((a, b) => a.created_at.localeCompare(b.created_at) || a.id - b.id);
  const join = async () => {
    setBusy(true);
    try {
      const pdf = await joinToPdf(ordered, title || null);
      await uploadOne(owner, { name: `${(title || 'document').replace(/[\\/:*?"<>|]+/g, '_')}.pdf`, type: 'application/pdf', data: pdf.data, pages: pdf.pages },
        { title: title || null, category_id: type ? Number(type) : null, note: null });
      await refresh(owner);
      toast(t('dmJoined'));
      onClose();
    } catch (e) {
      toast(e instanceof ApiError ? e.message : `${t('error')}${e instanceof Error ? `: ${e.message}` : ''}`, 'bad');
    } finally {
      setBusy(false);
    }
  };
  return (
    <Dialog icon="pdf" iconTone="red" title={t('dmJoinPdf')} subtitle={`${number(ordered.length)} ${t('filesWord')}`} width={520} onClose={onClose} closeOnOverlay={false}
      footer={<><span className="grow" /><Button onClick={onClose}>{t('cancel')}</Button><Button variant="primary" icon="pdf" busy={busy} disabled={ordered.length < 2} onClick={() => void join()}>{t('dmMakePdf')}</Button></>}>
      <p className="muted small" style={{ marginTop: 0 }}>{t('dmJoinHint')}</p>
      {usable.length < docs.length && <p className="small c-amber">{t('dmJoinSkipped')}</p>}
      <div className="form-grid cols-1" style={{ padding: 0 }}>
        <TextField label={t('dmTitle')} value={title} onValue={setTitle} autoFocus />
        <TypePicker owner={owner.owner} value={type} onValue={setType} />
      </div>
    </Dialog>
  );
}

