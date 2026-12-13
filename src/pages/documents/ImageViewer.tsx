import { createPortal } from 'react-dom';
import { useEffect, useRef, useState } from 'react';
import { Icon, type IconName } from '../../ui/Icon';
import { useI18n } from '../../lib/i18n';
import type { DocumentRow } from '../../lib/types';
import { isImage, isPdf, docIcon, sizeText } from './docs';
import { useHost } from '../../ui/popups';

/**
 * The app's own viewer: a dark full-window layer over the app with zoom,
 * pan, fit, rotate, previous / next and a strip of the other files.
 */
export function ImageViewer({ docs, startId, typeName, onClose, onSave, onPrint, onEdit, onDetails, onRestore, canEdit }: {
  docs: DocumentRow[]; startId: number; typeName: (d: DocumentRow) => string; onClose: () => void;
  onSave: (d: DocumentRow) => void; onPrint: (d: DocumentRow) => void; onEdit: (d: DocumentRow) => void; onDetails: (d: DocumentRow) => void; onRestore: (d: DocumentRow) => void; canEdit: boolean;
}) {
  const { win: window, doc: document } = useHost();
  const { t, number } = useI18n();
  const [id, setId] = useState(startId);
  const i = Math.max(0, docs.findIndex((d) => d.id === id));
  useEffect(() => { if (docs.length === 0) onClose(); }, [docs.length]); // eslint-disable-line react-hooks/exhaustive-deps
  const d = docs[i];
  const [zoom, setZoom] = useState<number | 'fit'>('fit');
  const [rot, setRot] = useState(0);
  const [pan, setPan] = useState({ x: 0, y: 0 });
  const [info, setInfo] = useState(true);
  const drag = useRef<{ x: number; y: number; px: number; py: number } | null>(null);
  const strip = useRef<HTMLDivElement>(null);

  const go = (n: number) => { const next = docs[Math.min(docs.length - 1, Math.max(0, n))]; if (next) { setId(next.id); setZoom('fit'); setRot(0); setPan({ x: 0, y: 0 }); } };
  const zoomBy = (f: number) => setZoom((z) => Math.min(8, Math.max(0.1, (z === 'fit' ? 1 : z) * f)));

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') { e.stopPropagation(); onClose(); }
      else if (e.key === 'ArrowRight') go(document.documentElement.dir === 'rtl' ? i - 1 : i + 1);
      else if (e.key === 'ArrowLeft') go(document.documentElement.dir === 'rtl' ? i + 1 : i - 1);
      else if (e.key === '+' || e.key === '=') zoomBy(1.25);
      else if (e.key === '-') zoomBy(0.8);
      else if (e.key === '0') { setZoom('fit'); setPan({ x: 0, y: 0 }); }
      else if (e.key.toLowerCase() === 'r') setRot((r) => (r + 90) % 360);
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  });
  useEffect(() => { strip.current?.querySelector('.iv-strip .on')?.scrollIntoView({ inline: 'center', block: 'nearest' }); }, [id]);
  if (!d) return null;
  const turn = (d.rotation + rot) % 360;
  const scale = zoom === 'fit' ? 1 : zoom;

  const Tool = ({ icon, label, onClick, on, disabled }: { icon: IconName; label: string; onClick: () => void; on?: boolean; disabled?: boolean }) => (
    <button type="button" className={`iv-tool ${on ? 'on' : ''}`} title={label} aria-label={label} disabled={disabled} onClick={onClick}><Icon name={icon} size={18} /></button>
  );

  return createPortal(
    <div className="iv" role="dialog" aria-modal="true">
      <div className="iv-top">
        <div className="col" style={{ minWidth: 0 }}>
          <b className="ellipsis">{d.title || d.original_name}</b>
          <span className="iv-dim small ltr">{number(i + 1)} / {number(docs.length)}</span>
        </div>
        <span className="grow" />
        {isImage(d) && <>
          <Tool icon="zoomout" label={t('dmZoomOut')} onClick={() => zoomBy(0.8)} />
          <span className="iv-zoom ltr">{zoom === 'fit' ? t('ivFit') : `${Math.round(scale * 100)}%`}</span>
          <Tool icon="zoomin" label={t('dmZoomIn')} onClick={() => zoomBy(1.25)} />
          <Tool icon="fit" label={t('ivFit')} on={zoom === 'fit'} onClick={() => { setZoom('fit'); setPan({ x: 0, y: 0 }); }} />
          <span className="iv-sep" />
          <Tool icon="rotl" label={t('ivRotateLeft')} onClick={() => setRot((r) => (r + 270) % 360)} />
          <Tool icon="rotate" label={t('ivRotateRight')} onClick={() => setRot((r) => (r + 90) % 360)} />
          <span className="iv-sep" />
          <button type="button" className="iv-btn" disabled={!canEdit} onClick={() => onEdit(d)}><Icon name="crop" size={16} />{t('ivEditImage')}</button>
        </>}
        <Tool icon="print" label={t('dmPrint')} onClick={() => onPrint(d)} />
        <Tool icon="download" label={t('dmSave')} onClick={() => onSave(d)} />
        <Tool icon="info" label={t('ivDetails')} on={info} onClick={() => setInfo((v) => !v)} />
        <span className="iv-sep" />
        <Tool icon="x" label={t('close')} onClick={onClose} />
      </div>

      <div className="iv-body">
        <button type="button" className="iv-nav prev" disabled={i === 0} onClick={() => go(i - 1)} aria-label={t('ivPrevious')}><Icon name="chevl" size={26} /></button>
        <div className={`iv-stage ${zoom !== 'fit' ? 'zoomed' : ''}`}
          onWheel={(e) => { if (isImage(d)) zoomBy(e.deltaY < 0 ? 1.1 : 0.9); }}
          onMouseDown={(e) => { if (zoom !== 'fit') drag.current = { x: e.clientX, y: e.clientY, px: pan.x, py: pan.y }; }}
          onMouseMove={(e) => { const g = drag.current; if (g) setPan({ x: g.px + e.clientX - g.x, y: g.py + e.clientY - g.y }); }}
          onMouseUp={() => { drag.current = null; }} onMouseLeave={() => { drag.current = null; }}
          onDoubleClick={() => { if (isImage(d)) { setZoom((z) => (z === 'fit' ? 2 : 'fit')); setPan({ x: 0, y: 0 }); } }}>
          {isImage(d) && d.view_url ? (
            <img src={d.view_url} alt="" draggable={false} className={`iv-img rot${turn}`}
              style={{ transform: `translate(${pan.x}px, ${pan.y}px) scale(${scale}) rotate(${turn}deg)` }} />
          ) : isPdf(d) && d.view_url ? (
            <iframe className="iv-pdf" title={d.original_name} src={`${d.view_url}#view=FitH`} />
          ) : (
            <div className="iv-none"><Icon name={docIcon(d).icon} size={56} /><span>{t('dmNoPreview')}</span></div>
          )}
        </div>
        <button type="button" className="iv-nav next" disabled={i === docs.length - 1} onClick={() => go(i + 1)} aria-label={t('ivNext')}><Icon name="chevr" size={26} /></button>

        {info && (
          <aside className="iv-info">
            <div className="pane-title">{t('ivDetails')}</div>
            <dl>
              <dt>{t('dmDocType')}</dt><dd>{typeName(d) || '—'}</dd>
              <dt>{t('note')}</dt><dd>{d.note || '—'}</dd>
              <dt>{t('dmUploaded')}</dt><dd className="ltr" style={{ textAlign: 'start' }}>{d.created_at.slice(0, 16)}</dd>
              <dt>{t('dmBy')}</dt><dd>{d.created_by_name || t('dmOldSystem')}</dd>
              <dt>{t('dmSize')}</dt><dd className="ltr" style={{ textAlign: 'start' }}>{sizeText(d.size_bytes)}{d.page_count ? ` · ${d.page_count} ${t('dmPages')}` : ''}</dd>
              {d.edited_at && <><dt>{t('ieEdited')}</dt><dd><span className="ltr">{d.edited_at.slice(0, 16)}</span>{d.edited_by_name ? ` · ${d.edited_by_name}` : ''}</dd></>}
            </dl>
            <button type="button" className="iv-btn" disabled={!canEdit} onClick={() => onDetails(d)}><Icon name="info" size={16} />{t('ivEditDetails')}</button>
            {d.has_original && <button type="button" className="iv-btn" disabled={!canEdit} onClick={() => onRestore(d)}><Icon name="undo" size={16} />{t('ieRestore')}</button>}
          </aside>
        )}
      </div>

      <div ref={strip} className="iv-strip">
        {docs.map((x) => (
          <button type="button" key={x.id} className={x.id === d.id ? 'on' : ''} onClick={() => go(docs.indexOf(x))} title={x.title || x.original_name}>
            {x.thumb_url || (isImage(x) && x.view_url) ? <img src={x.thumb_url ?? x.view_url ?? ''} alt="" loading="lazy" className={`rot${x.rotation}`} /> : <Icon name={docIcon(x).icon} size={22} />}
          </button>
        ))}
      </div>
    </div>,
    document.body,
  );
}
