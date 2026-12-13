import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Dialog, useHost } from '../../ui/popups';
import { Button, Segmented, Spinner } from '../../ui/controls';
import { Icon, type IconName } from '../../ui/Icon';
import { useI18n } from '../../lib/i18n';
import type { DocumentRow } from '../../lib/types';
import { canvasJpeg, fetchDoc, ownerOf, replaceImage, uploadOne } from './docs';

/** Crop box in percent of the (straightened) picture. */
type Box = { x: number; y: number; w: number; h: number };
type Colour = 'original' | 'grey' | 'bw' | 'enhance';
type Edit = { crop: Box; turn: number; flip: boolean; straighten: number; light: number; contrast: number; colour: Colour };
type Ratio = 'free' | 'a4' | 'square' | 'whole';

const WHOLE: Box = { x: 0, y: 0, w: 100, h: 100 };
/** The largest side of a saved image; bigger photos are made smaller. */
const MAX_SIDE = 4000;

/** The CSS (and canvas) filter of the light and colour settings. */
export function editFilter(e: Pick<Edit, 'light' | 'contrast' | 'colour'>): string {
  const look = { original: '', grey: 'grayscale(1)', bw: 'grayscale(1) contrast(2.2) brightness(1.15)', enhance: 'contrast(1.25) saturate(1.1) brightness(1.05)' }[e.colour];
  return `${look} brightness(${1 + e.light / 100}) contrast(${1 + e.contrast / 100})`.trim();
}

/** How much a straightened picture is enlarged so no empty corners show. */
export function coverScale(w: number, h: number, degrees: number): number {
  const a = Math.abs((degrees * Math.PI) / 180);
  return Math.max((w * Math.cos(a) + h * Math.sin(a)) / w, (w * Math.sin(a) + h * Math.cos(a)) / h);
}

/** Draws the edited picture: straighten and light first, then crop, then turn and flip. */
export function renderEdit(img: HTMLImageElement, e: Edit): HTMLCanvasElement {
  const W = img.naturalWidth;
  const H = img.naturalHeight;
  const base = document.createElement('canvas');
  base.width = W;
  base.height = H;
  const b = base.getContext('2d')!;
  b.fillStyle = '#fff';
  b.fillRect(0, 0, W, H);
  b.filter = editFilter(e);
  b.translate(W / 2, H / 2);
  b.rotate((e.straighten * Math.PI) / 180);
  const k = coverScale(W, H, e.straighten);
  b.scale(k, k);
  b.drawImage(img, -W / 2, -H / 2);

  const cx = Math.round((e.crop.x / 100) * W);
  const cy = Math.round((e.crop.y / 100) * H);
  const cw = Math.max(1, Math.round((e.crop.w / 100) * W));
  const ch = Math.max(1, Math.round((e.crop.h / 100) * H));
  const fit = Math.min(1, MAX_SIDE / Math.max(cw, ch));
  const ow = Math.round(cw * fit);
  const oh = Math.round(ch * fit);
  const side = e.turn % 180 !== 0;
  const out = document.createElement('canvas');
  out.width = side ? oh : ow;
  out.height = side ? ow : oh;
  const o = out.getContext('2d')!;
  o.translate(out.width / 2, out.height / 2);
  o.rotate((e.turn * Math.PI) / 180);
  o.scale(e.flip ? -1 : 1, 1);
  o.drawImage(base, cx, cy, cw, ch, -ow / 2, -oh / 2, ow, oh);
  return out;
}

/** A box of the given width:height shape, as large as fits, in the middle. */
function shaped(ratio: number, W: number, H: number): Box {
  let w = W;
  let h = W / ratio;
  if (h > H) { h = H; w = H * ratio; }
  return { x: ((W - w) / 2 / W) * 100, y: ((H - h) / 2 / H) * 100, w: (w / W) * 100, h: (h / H) * 100 };
}

/**
 * A light editor for one image: crop, turn, flip, straighten, light,
 * contrast and colour. Saving draws the result on a canvas and either
 * replaces the document's file (the server keeps the original, which can be
 * restored) or adds it as a new document.
 */
export function ImageEditor({ d, onClose, onSaved }: { d: DocumentRow; onClose: () => void; onSaved: (asCopy: boolean) => Promise<void> | void }) {
  const { t } = useI18n();
  const start: Edit = { crop: WHOLE, turn: d.rotation, flip: false, straighten: 0, light: 0, contrast: 0, colour: 'original' };
  const [hist, setHist] = useState<Edit[]>([start]);
  const [at, setAt] = useState(0);
  const [lastKey, setLastKey] = useState('');
  const [ratio, setRatio] = useState<Ratio>('free');
  const [asNew, setAsNew] = useState(false);
  const [img, setImg] = useState<HTMLImageElement | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [box, setBox] = useState({ w: 0, h: 0 });
  const stage = useRef<HTMLDivElement>(null);
  const frame = useRef<HTMLDivElement>(null);
  const drag = useRef<{ mode: string; x: number; y: number; box: Box } | null>(null);
  const e = hist[at];

  // The file itself (not a link), so the canvas may read it back.
  useEffect(() => {
    let url = '';
    let gone = false;
    fetchDoc(d).then((blob) => {
      if (gone) return;
      url = URL.createObjectURL(blob);
      const image = new Image();
      image.onload = () => !gone && setImg(image);
      image.onerror = () => setError(t('ieCannotOpen'));
      image.src = url;
    }).catch((x) => setError(x instanceof Error ? x.message : t('error')));
    return () => { gone = true; if (url) URL.revokeObjectURL(url); };
  }, [d.id]); // eslint-disable-line react-hooks/exhaustive-deps

  /** A change; the same slider moving again replaces its last step, so Undo takes it back in one go. */
  const set = (p: Partial<Edit>, key = '') => {
    const next = { ...e, ...p };
    if (key && key === lastKey) {
      setHist([...hist.slice(0, at), next]);
    } else {
      setHist([...hist.slice(0, at + 1), next]);
      setAt(at + 1);
    }
    setLastKey(key);
  };

  const W = img?.naturalWidth ?? 1;
  const H = img?.naturalHeight ?? 1;
  const side = e.turn % 180 !== 0;
  // The frame's own size (before it is turned) so the turned picture fits the stage.
  const fit = Math.min(box.w / (side ? H : W), box.h / (side ? W : H)) || 0;
  const fw = W * fit;
  const fh = H * fit;

  const onDown = (mode: string) => (ev: React.MouseEvent) => {
    ev.preventDefault();
    ev.stopPropagation();
    drag.current = { mode, x: ev.clientX, y: ev.clientY, box: e.crop };
  };
  const onMove = (ev: React.MouseEvent) => {
    const g = drag.current;
    if (!g || !fit) return;
    // Mouse movement in the frame's own (unturned, unflipped) directions.
    let mx = ev.clientX - g.x;
    let my = ev.clientY - g.y;
    const r = (((e.turn % 360) + 360) % 360) as 0 | 90 | 180 | 270;
    [mx, my] = r === 90 ? [my, -mx] : r === 180 ? [-mx, -my] : r === 270 ? [-my, mx] : [mx, my];
    if (e.flip) mx = -mx;
    const dx = (mx / fw) * 100;
    const dy = (my / fh) * 100;
    let { x, y, w, h } = g.box;
    if (g.mode === 'move') {
      x = Math.min(100 - w, Math.max(0, x + dx));
      y = Math.min(100 - h, Math.max(0, y + dy));
    } else {
      if (g.mode.includes('w')) { x = Math.min(g.box.x + g.box.w - 5, Math.max(0, g.box.x + dx)); w = g.box.x + g.box.w - x; }
      if (g.mode.includes('e')) w = Math.min(100 - x, Math.max(5, g.box.w + dx));
      if (g.mode.includes('n')) { y = Math.min(g.box.y + g.box.h - 5, Math.max(0, g.box.y + dy)); h = g.box.y + g.box.h - y; }
      if (g.mode.includes('s')) h = Math.min(100 - y, Math.max(5, g.box.h + dy));
    }
    set({ crop: { x, y, w, h } }, `crop-${g.mode}-${g.x}-${g.y}`);
    setRatio('free');
  };
  const onUp = () => { drag.current = null; };

  const pickRatio = (v: Ratio) => {
    setRatio(v);
    if (v === 'whole' || v === 'free') set({ crop: WHOLE });
    // A4 and square as they look after turning.
    else {
      const want = v === 'square' ? 1 : side ? 297 / 210 : 210 / 297;
      set({ crop: shaped(want, W, H) });
    }
  };

  const save = async () => {
    if (!img) return;
    setBusy(true);
    setError('');
    try {
      const blob = await canvasJpeg(renderEdit(img, e), 0.9);
      if (asNew) {
        await uploadOne(ownerOf(d), { name: d.original_name.replace(/\.[^.]+$/, '') + '-edited.jpg', type: 'image/jpeg', data: blob },
          { title: d.title, category_id: d.category_id, note: d.note });
      } else {
        await replaceImage(d, blob);
      }
      await onSaved(asNew);
    } catch (x) {
      setError(x instanceof Error ? x.message : t('error'));
      setBusy(false);
    }
  };

  const changed = at > 0;
  const k = coverScale(W, H, e.straighten);
  const c = e.crop;
  // Plain functions, not components: a component made inside render is a new type each time,
  // so React rebuilt the slider on every change and the drag stopped after one step.
  const tool = ({ icon, label, onClick, on }: { icon: IconName; label: string; onClick: () => void; on?: boolean }) => (
    <button type="button" key={label} className={`ie-tool ${on ? 'on' : ''}`} onClick={onClick}><Icon name={icon} size={18} /><span>{label}</span></button>
  );
  const slider = ({ icon, label, value, min, max, onValue }: { icon: IconName; label: string; value: number; min: number; max: number; onValue: (v: number) => void }) => (
    <label className="ie-slider">
      <span className="row" style={{ gap: 6 }}><Icon name={icon} size={15} />{label}<span className="grow" /><b className="ltr">{value > 0 ? `+${value}` : value}</b></span>
      <input type="range" min={min} max={max} value={value} onChange={(x) => onValue(Number(x.target.value))} onDoubleClick={() => onValue(0)} />
    </label>
  );

  return (
    <Dialog large bare icon="crop" iconTone="violet" title={`${t('ivEditImage')} · ${d.title || d.original_name}`} subtitle={t('ieHint')} closeOnOverlay={false} onClose={onClose}
      onKeyDown={(ev) => {
        if (!(ev.ctrlKey || ev.metaKey) || (ev.target as HTMLElement).closest('input[type=text], textarea')) return;
        if (ev.key.toLowerCase() === 'z' && at > 0) { ev.preventDefault(); setAt(at - 1); setLastKey(''); }
        if (ev.key.toLowerCase() === 'y' && at < hist.length - 1) { ev.preventDefault(); setAt(at + 1); setLastKey(''); }
      }}
      footer={<>
        <Button icon="undo" disabled={at === 0 || busy} onClick={() => { setAt(at - 1); setLastKey(''); }}>{t('ieUndo')}</Button>
        <Button icon="redo" disabled={at === hist.length - 1 || busy} onClick={() => { setAt(at + 1); setLastKey(''); }}>{t('ieRedo')}</Button>
        <Button disabled={!changed || busy} onClick={() => { setHist([start]); setAt(0); setLastKey(''); setRatio('free'); }}>{t('ieReset')}</Button>
        <span className="grow" />
        {error && <span className="c-red small">{error}</span>}
        <label className="row small" style={{ gap: 6 }}><input type="checkbox" checked={asNew} onChange={(x) => setAsNew(x.target.checked)} />{t('ieSaveAsNew')}</label>
        <Button onClick={onClose}>{t('cancel')}</Button>
        <Button variant="primary" icon="check" disabled={!changed || !img || busy} onClick={save}>{busy ? t('ieSaving') : t('save')}</Button>
      </>}>
      <div className="ie-wrap" onMouseMove={onMove} onMouseUp={onUp} onMouseLeave={onUp}>
        <div ref={stage} className="ie-stage">
          <StageSize el={stage} onSize={setBox} />
          {!img ? (error ? <span className="c-red">{error}</span> : <Spinner size={28} />) : (
            <div ref={frame} className="ie-frame" style={{ width: fw, height: fh, transform: `rotate(${e.turn}deg) scaleX(${e.flip ? -1 : 1})` }}>
              <div className="ie-clip">
                <img src={img.src} alt="" draggable={false} style={{ filter: editFilter(e), transform: `rotate(${e.straighten}deg) scale(${k})` }} />
              </div>
              <div className="ie-shade" style={{ clipPath: `polygon(0 0, 100% 0, 100% 100%, 0 100%, 0 ${c.y}%, ${c.x}% ${c.y}%, ${c.x}% ${c.y + c.h}%, ${c.x + c.w}% ${c.y + c.h}%, ${c.x + c.w}% ${c.y}%, 0 ${c.y}%)` }} />
              <div className="ie-crop" style={{ left: `${c.x}%`, top: `${c.y}%`, width: `${c.w}%`, height: `${c.h}%` }} onMouseDown={onDown('move')}>
                <i className="ie-third v1" /><i className="ie-third v2" /><i className="ie-third h1" /><i className="ie-third h2" />
                {['nw', 'n', 'ne', 'e', 'se', 's', 'sw', 'w'].map((m) => <span key={m} className={`ie-h ${m}`} onMouseDown={onDown(m)} />)}
              </div>
            </div>
          )}
        </div>

        <aside className="ie-panel">
          <div className="pane-title">{t('ieCrop')}</div>
          <Segmented value={ratio} onValue={pickRatio} label={t('ieCrop')}
            options={[{ value: 'free', label: t('ieFree') }, { value: 'a4', label: 'A4' }, { value: 'square', label: t('ieSquare') }, { value: 'whole', label: t('ieWhole') }]} />

          <div className="pane-title">{t('ieTurn')}</div>
          <div className="ie-tools">
            {tool({ icon: 'rotl', label: t('ivRotateLeft'), onClick: () => set({ turn: (e.turn + 270) % 360 }) })}
            {tool({ icon: 'rotate', label: t('ivRotateRight'), onClick: () => set({ turn: (e.turn + 90) % 360 }) })}
            {tool({ icon: 'flip', label: t('ieFlip'), on: e.flip, onClick: () => set({ flip: !e.flip }) })}
          </div>
          {slider({ icon: 'straighten', label: t('ieStraighten'), value: e.straighten, min: -15, max: 15, onValue: (v) => set({ straighten: v }, 'straighten') })}

          <div className="pane-title">{t('ieLightTitle')}</div>
          {slider({ icon: 'sun', label: t('ieLight'), value: e.light, min: -50, max: 50, onValue: (v) => set({ light: v }, 'light') })}
          {slider({ icon: 'contrast', label: t('ieContrast'), value: e.contrast, min: -50, max: 50, onValue: (v) => set({ contrast: v }, 'contrast') })}

          <div className="pane-title">{t('ieColour')}</div>
          <div className="ie-looks">
            {(['original', 'enhance', 'grey', 'bw'] as const).map((look) => (
              <button type="button" key={look} className={e.colour === look ? 'on' : ''} onClick={() => set({ colour: look })}>
                <span>{img && <img src={img.src} alt="" style={{ filter: editFilter({ colour: look, light: 0, contrast: 0 }) }} />}</span>
                {t(look === 'original' ? 'ieOriginal' : look === 'enhance' ? 'ieEnhance' : look === 'grey' ? 'ieGrey' : 'ieBw')}
              </button>
            ))}
          </div>
          <p className="muted small ie-note"><Icon name="info" size={14} /> {asNew ? t('ieNoteNew') : t('ieNoteReplace')}</p>
        </aside>
      </div>
    </Dialog>
  );
}

/**
 * Keeps the stage size current. It lives inside the dialog so it knows which window the dialog is in:
 * a ResizeObserver from the main window never reports on an element that has moved to a dialog window,
 * which left the picture at the tiny size it had before the window opened.
 */
function StageSize({ el, onSize }: { el: React.RefObject<HTMLDivElement | null>; onSize: (b: { w: number; h: number }) => void }) {
  const { win } = useHost();
  useLayoutEffect(() => {
    const n = el.current;
    if (!n) return;
    const read = () => onSize({ w: n.clientWidth - 56, h: n.clientHeight - 56 });
    const RO = (win as Window & typeof globalThis).ResizeObserver ?? ResizeObserver;
    const ro = new RO(read);
    ro.observe(n);
    win.addEventListener('resize', read);
    read();
    return () => { ro.disconnect(); win.removeEventListener('resize', read); };
  }, [win, el, onSize]);
  return null;
}
