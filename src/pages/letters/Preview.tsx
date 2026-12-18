import { useEffect, useRef, useState, type ReactNode, type RefObject } from 'react';
import { Button, SelectField } from '../../ui/controls';
import { Icon } from '../../ui/Icon';
import { Dialog, useHost } from '../../ui/popups';
import { A4_H, A4_W, LetterSheet, type SheetData, type SheetPick } from './LetterSheet';
import { useLetterText } from './text';

/** 'width' and 'page' follow the space; a number is a fixed percent. */
export type Zoom = 'width' | 'page' | number;

const KEY = 'keu.letter.preview';
type Saved = { width?: number; zoom?: Zoom; winZoom?: Zoom };
const read = (): Saved => {
  try { return JSON.parse(localStorage.getItem(KEY) ?? '{}') as Saved; } catch { return {}; }
};
const save = (c: Saved) => localStorage.setItem(KEY, JSON.stringify({ ...read(), ...c }));

/** The inner size of an element (measured with its own window's ResizeObserver, so it works in a dialog window too). */
function useSize(ref: RefObject<HTMLElement | null>) {
  const { win } = useHost();
  const [size, setSize] = useState({ w: 0, h: 0 });
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const RO = (win as unknown as { ResizeObserver?: typeof ResizeObserver }).ResizeObserver ?? ResizeObserver;
    const ro = new RO((entries) => {
      const r = entries[0].contentRect;
      setSize({ w: r.width, h: r.height });
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, [win, ref]);
  return size;
}

const scaleOf = (zoom: Zoom, box: { w: number; h: number }, pad = 28) => {
  if (typeof zoom === 'number') return zoom / 100;
  const byWidth = Math.max(0.15, (box.w - pad) / A4_W);
  return zoom === 'width' ? byWidth : Math.max(0.15, Math.min(byWidth, (box.h - pad) / A4_H));
};

function ZoomButtons({ zoom, onZoom }: { zoom: Zoom; onZoom: (z: Zoom) => void }) {
  const l = useLetterText();
  return (
    <span className="lt-zoom">
      <button type="button" className={zoom === 'width' ? 'on' : ''} title={l('ltFitWidth')} aria-label={l('ltFitWidth')} onClick={() => onZoom('width')}><Icon name="fitwidth" size={15} /></button>
      <button type="button" className={zoom === 'page' ? 'on' : ''} title={l('ltWholePage')} aria-label={l('ltWholePage')} onClick={() => onZoom('page')}><Icon name="fitpage" size={15} /></button>
    </span>
  );
}

/**
 * The preview beside the letter text: a drag handle to make it wider, Fit
 * width / Whole page, and a button that opens it in its own window. Clicking
 * a part of the letter jumps to its setting (`pick`).
 */
export function PreviewPane({ data, pick, onDetach, detached, big, extra }: {
  data: SheetData; pick?: SheetPick; onDetach: () => void; detached?: boolean;
  /** The issued-letter view: the pane takes the free space, no drag handle. */
  big?: boolean;
  extra?: ReactNode;
}) {
  const l = useLetterText();
  const { doc } = useHost();
  const [width, setWidth] = useState(() => read().width ?? 470);
  const [zoom, setZoom] = useState<Zoom>(() => read().zoom ?? 'width');
  const scroll = useRef<HTMLDivElement>(null);
  const box = useSize(scroll);
  const scale = scaleOf(zoom, box);
  const changeZoom = (z: Zoom) => { setZoom(z); save({ zoom: z }); };

  // Drag the handle on the pane's inner edge: towards the text makes it wider.
  const drag = (e: React.PointerEvent) => {
    e.preventDefault();
    const rtl = doc.documentElement.dir === 'rtl';
    const startX = e.clientX;
    const startW = width;
    const max = Math.max(420, (doc.defaultView?.innerWidth ?? 1400) * 0.6);
    let last = startW;
    const move = (ev: PointerEvent) => {
      const d = rtl ? ev.clientX - startX : startX - ev.clientX;
      last = Math.round(Math.min(max, Math.max(320, startW + d)));
      setWidth(last);
    };
    const up = () => {
      doc.removeEventListener('pointermove', move);
      doc.removeEventListener('pointerup', up);
      doc.body.classList.remove('lt-dragging');
      save({ width: last });
    };
    doc.body.classList.add('lt-dragging');
    doc.addEventListener('pointermove', move);
    doc.addEventListener('pointerup', up);
  };

  return (
    <div className={`lt-preview ${big ? 'big' : ''}`} style={big ? undefined : { width }}>
      {!big && <div className="lt-split" role="separator" aria-orientation="vertical" title={l('ltDragWider')} onPointerDown={drag} onDoubleClick={() => { setWidth(470); save({ width: 470 }); }} />}
      <div className="lt-preview-head">
        <Icon name="eye" size={15} />
        <span className="grow">{l('ltPreview')}{pick && <span className="muted lt-pick-hint"> · {l('ltClickPart')}</span>}</span>
        {extra}
        <ZoomButtons zoom={zoom} onZoom={changeZoom} />
        <Button size="sm" icon="viewer" onClick={onDetach} disabled={detached} title={l('ltOwnWindowHint')}>{l('ltOwnWindow')}</Button>
      </div>
      <div ref={scroll} className="lt-preview-scroll" onDoubleClick={(e) => { if (!(e.target as HTMLElement).closest('.lt-part')) onDetach(); }}>
        {box.w > 0 && <LetterSheet data={data} scale={scale} pick={pick} />}
      </div>
    </div>
  );
}

const ZOOMS = [50, 75, 100, 125, 150, 200];

/**
 * The letter at full size in its own window (it can go to a second screen).
 * It follows the editor live; a click on a part brings the editor forward on
 * that part's setting.
 */
export function PreviewWindow({ title, data, pick, onClose, actions }: {
  title: string; data: SheetData; pick?: SheetPick; onClose: () => void;
  /** Extra toolbar buttons (Print, PDF on an issued letter). */
  actions?: ReactNode;
}) {
  const l = useLetterText();
  const [zoom, setZoom] = useState<Zoom>(() => read().winZoom ?? 'width');
  const scroll = useRef<HTMLDivElement>(null);
  const box = useSize(scroll);
  const scale = scaleOf(zoom, box, 48);
  const change = (z: Zoom) => { setZoom(z); save({ winZoom: z }); };
  const value = typeof zoom === 'number' ? String(zoom) : zoom;
  return (
    <Dialog title={title} icon="eye" width={880} height={1040} modeless bare closeOnOverlay={false} onClose={onClose}>
      <div className="lt-pw">
        <div className="lt-pw-bar">
          <ZoomButtons zoom={zoom} onZoom={change} />
          <div style={{ width: 150 }}>
            <SelectField value={value} onValue={(v) => change(v === 'width' || v === 'page' ? v : Number(v))} options={[
              { value: 'width', label: l('ltFitWidth') }, { value: 'page', label: l('ltWholePage') },
              ...ZOOMS.map((z) => ({ value: String(z), label: `${z}%` })),
            ]} />
          </div>
          <span className="muted small ltr">{Math.round(scale * 100)}%</span>
          <span className="grow" />
          {pick && <span className="muted small">{l('ltClickPart')}</span>}
          {actions}
        </div>
        <div ref={scroll} className="lt-pw-scroll">
          {box.w > 0 && <LetterSheet data={data} scale={scale} pick={pick} />}
        </div>
      </div>
    </Dialog>
  );
}
