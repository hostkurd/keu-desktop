import { QrSvg } from '../engineers/PersonalQr';
import { Fragment, forwardRef, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode, type CSSProperties } from 'react';
import { createPortal } from 'react-dom';
import { useI18n } from '../../lib/i18n';
import { Icon } from '../../ui/Icon';
import { cellObj, cellText, type Block, type Cell, type Column, type ReportDoc } from './model';

export type PageSetup = { orientation: 'portrait' | 'landscape'; margins: 'normal' | 'narrow' | 'wide' };
export type PageMeta = {
  date: string; preparedBy: string; dateLabel: string; preparedLabel: string; pageWord: string; ofWord: string;
  /** Settings > Reports: the union's own lines (address, phones...) and "Page x of y". */
  footer?: string[]; footerPage?: boolean;
};

/** A4 at 96 dpi. */
export const pageSize = (o: PageSetup['orientation']) => (o === 'landscape' ? { w: 1123, h: 794 } : { w: 794, h: 1123 });
export const marginPx = (m: PageSetup['margins']) => (m === 'narrow' ? 26 : m === 'wide' ? 72 : 45);
const GAP = 12;

/** A piece of a block on one page: a table may be split by rows, with its header repeated. */
type Frag = { b: number; from?: number; to?: number; title?: boolean; foot?: boolean };

const isLtr = (col: Column | undefined, c: Cell) => cellObj(c).ltr ?? (col?.kind === 'ltr' || col?.kind === 'num');

/** Marks every match of the find text inside `text`. */
function hl(text: string, find: string): ReactNode {
  if (!find || !text) return text;
  const lower = text.toLowerCase();
  const q = find.toLowerCase();
  const out: ReactNode[] = [];
  let at = 0;
  for (let i = lower.indexOf(q); i >= 0; i = lower.indexOf(q, at)) {
    if (i > at) out.push(text.slice(at, i));
    out.push(<mark key={i} className="rp-hit">{text.slice(i, i + q.length)}</mark>);
    at = i + q.length;
  }
  if (out.length === 0) return text;
  if (at < text.length) out.push(text.slice(at));
  return out;
}

function CellView({ c, col, find, tag: Tag = 'td' }: { c: Cell; col?: Column; find: string; tag?: 'td' | 'dd' }) {
  const o = cellObj(c);
  const cls = [col?.kind === 'num' && 'n', isLtr(col, c) && 'ltr', (o.bold ?? col?.bold) && 'b', o.tone].filter(Boolean).join(' ');
  return <Tag className={cls || undefined}>{o.chips ? <span className="rp-chips">{o.chips.map((x) => <i key={x.v} className={x.tone}>{hl(x.v, find)}</i>)}</span> : hl(cellText(c), find)}</Tag>;
}

function TableBlock({ block, from = 0, to, title = true, foot = true, find, measure, widths, fit }: {
  /** Shrinks the letters of a table too wide for the page. */
  fit?: number;
  block: Extract<Block, { kind: 'table' }>; from?: number; to?: number; title?: boolean; foot?: boolean; find: string; measure?: boolean;
  /** Column widths measured over all rows, so every page's piece lines up and wraps as measured. */
  widths?: number[];
}) {
  const rows = block.rows.slice(from, to ?? block.rows.length);
  return (
    <div className="rp-block" data-part="table" style={fit && fit < 1 ? { '--fit': fit } as CSSProperties : undefined}>
      {title && block.title && <h4 data-part="title">{hl(block.title, find)}</h4>}
      <table className="rp-t" style={widths ? { tableLayout: 'fixed' } : undefined}>
        {widths ? <colgroup>{widths.map((w, i) => <col key={i} style={{ width: w }} />)}</colgroup>
          : block.columns.some((c) => c.width) && <colgroup>{block.columns.map((c, i) => <col key={i} style={{ width: c.width }} />)}</colgroup>}
        <thead data-part="thead"><tr>{block.columns.map((c, i) => <th key={i} className={c.kind === 'num' ? 'n' : undefined}>{hl(c.label, find)}</th>)}</tr></thead>
        <tbody>
          {rows.map((r, i) => <tr key={from + i} data-ref={block.rowRefs?.[from + i]} data-part={measure ? 'row' : undefined}>{block.columns.map((c, j) => <CellView key={j} c={r[j]} col={c} find={find} />)}</tr>)}
          {block.rows.length === 0 && <tr data-part={measure ? 'row' : undefined}><td colSpan={block.columns.length} className="rp-empty">{block.empty ?? '—'}</td></tr>}
        </tbody>
        {foot && block.foot && <tfoot data-part="tfoot"><tr>{block.columns.map((c, j) => <CellView key={j} c={block.foot![j]} col={c} find={find} />)}</tr></tfoot>}
      </table>
    </div>
  );
}

const esc = (t: string) => t.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const cellHtml = (c: Cell, col?: Column) => {
  const o = cellObj(c);
  const cls = [col?.kind === 'num' && 'n', isLtr(col, c) && 'ltr', (o.bold ?? col?.bold) && 'b', o.tone].filter(Boolean).join(' ');
  return `<td${cls ? ` class="${cls}"` : ''}>${o.chips ? `<span class="rp-chips">${o.chips.map((x) => `<i class="${x.tone ?? ''}">${esc(x.v)}</i>`).join('')}</span>` : esc(cellText(c))}</td>`;
};

/**
 * The same table as <TableBlock measure>, written as HTML text: a list of
 * 20,000 engineers is drawn for measuring many times faster this way.
 */
function tableHtml(block: Extract<Block, { kind: 'table' }>): string {
  const cols = block.columns;
  const parts: string[] = ['<div class="rp-block" data-part="table">'];
  if (block.title) parts.push(`<h4 data-part="title">${esc(block.title)}</h4>`);
  parts.push('<table class="rp-t">');
  if (cols.some((c) => c.width)) parts.push(`<colgroup>${cols.map((c) => `<col style="width:${typeof c.width === 'number' ? `${c.width}px` : c.width ?? 'auto'}">`).join('')}</colgroup>`);
  parts.push(`<thead data-part="thead"><tr>${cols.map((c) => `<th${c.kind === 'num' ? ' class="n"' : ''}>${esc(c.label)}</th>`).join('')}</tr></thead><tbody>`);
  for (const r of block.rows) parts.push(`<tr data-part="row">${cols.map((c, j) => cellHtml(r[j], c)).join('')}</tr>`);
  if (block.rows.length === 0) parts.push(`<tr data-part="row"><td colspan="${cols.length}" class="rp-empty">${esc(block.empty ?? '—')}</td></tr>`);
  parts.push('</tbody>');
  if (block.foot) parts.push(`<tfoot data-part="tfoot"><tr>${cols.map((c, j) => cellHtml(block.foot![j], c)).join('')}</tr></tfoot>`);
  parts.push('</table></div>');
  return parts.join('');
}

function BlockView({ block, find }: { block: Block; find: string }) {
  switch (block.kind) {
    case 'heading': return <h4 className="rp-block">{hl(block.text, find)}</h4>;
    case 'note': return <p className="rp-block rp-note">{hl(block.text, find)}</p>;
    case 'sign': return <div className="rp-block rp-sign">{block.labels.map((l) => <span key={l}>{l}: ______________</span>)}</div>;
    case 'project': return <div className="rp-block rp-proj"><div><span className="rp-code"><bdi dir="ltr">{block.code}</bdi></span><dl className="rp-kv">{block.items.map(([k, v], i) => <Fragment key={i}><dt>{k}</dt><CellView tag="dd" c={v} find={find} /></Fragment>)}</dl></div><QrSvg text={block.qr} size={112} /></div>;
    case 'cards':
      return <div className="rp-block rp-cards" style={{ gridTemplateColumns: `repeat(${Math.min(4, block.items.length)}, 1fr)` }}>
        {block.items.map((c, i) => <div key={i} className={c.tone}><b className={c.ltr ? 'ltr' : undefined}>{hl(c.value, find)}</b>{hl(c.label, find)}</div>)}
      </div>;
    case 'kv': {
      const kv = <dl className={`rp-kv ${block.box ? 'rp-box' : ''}`}>
        {block.items.map(([k, v], i) => <Fragment key={i}><dt>{hl(k, find)}</dt><CellView tag="dd" c={v} find={find} /></Fragment>)}
      </dl>;
      if (block.photo === undefined) return <div className="rp-block">{kv}</div>;
      return <div className="rp-block rp-person">
        <div className="rp-photo">{block.photo ? <img src={block.photo} alt="" /> : <Icon name="user" size={46} />}</div>
        {kv}
      </div>;
    }
    case 'table': return <TableBlock block={block} find={find} />;
  }
}

function Head({ meta }: { meta: PageMeta }) {
  return (
    <div className="rp-head" data-part="head">
      <img src="/logo.svg" alt="" />
      <div className="grow col"><b>یەکێتی ئەندازیارانی کوردستان</b><span className="rp-en">Kurdistan Engineers Union</span></div>
      <div className="col rp-meta"><span>{meta.dateLabel}: <span className="ltr">{meta.date}</span></span><span>{meta.preparedLabel}: {meta.preparedBy}</span></div>
    </div>
  );
}

function Title({ doc, find }: { doc: ReportDoc; find: string }) {
  return <div className="rp-title" data-part="doctitle"><h2>{hl(doc.title, find)}</h2>{doc.subtitle && <span>{hl(doc.subtitle, find)}</span>}</div>;
}

/**
 * Phone numbers such as "0750 123 4567" keep their order in a Kurdish line:
 * every run of digits with spaces or dashes between them is set left to right.
 */
function ltrNumbers(line: string): ReactNode[] {
  return line.split(/(\+?\d[\d\s-]*\d)/).map((part, i) => (i % 2 ? <bdi key={i} dir="ltr">{part}</bdi> : part));
}

export function Foot({ meta, page, pages }: { meta: PageMeta; page: number; pages: number }) {
  const lines = meta.footer ?? [];
  const number = meta.footerPage ?? true;
  if (!lines.length && !number) return <div className="rp-foot rp-foot-empty" data-part="foot" />;
  // Khalat 2026-12-14: the union's own lines at the start side, the page number at the end.
  return (
    <div className="rp-foot" data-part="foot">
      <div className="rp-foot-text">{lines.map((l, i) => <span key={i}>{ltrNumbers(l)}</span>)}</div>
      {number && <span className="rp-foot-page">{meta.pageWord} {page} {meta.ofWord} {pages}</span>}
    </div>
  );
}

/** The least size a wide table shrinks to (12px letters become 7.5px). */
const LEAST_FIT = 0.62;
/** Shrinks a table that is wider than the page, such as a landscape report turned to portrait, until its last column is on the paper. */
function fitTable(el: HTMLElement): number {
  const table = el.querySelector('table')!;
  let fit = 1;
  const wide = () => { el.style.setProperty('--fit', String(fit)); return table.offsetWidth > el.clientWidth + 1; };
  if (!wide()) return 1;
  fit = Math.min(0.97, Math.ceil((el.clientWidth / table.offsetWidth) * 100) / 100);
  while (wide() && fit > LEAST_FIT) fit = Math.round((fit - 0.03) * 100) / 100;
  return fit;
}

/** Splits the blocks into pages by measuring them at the page's content width. */
function paginate(root: HTMLElement, doc: ReportDoc, contentH: number): { pages: Frag[][]; widths: Record<number, number[]>; fits: Record<number, number> } {
  const widths: Record<number, number[]> = {}; const fits: Record<number, number> = {};
  const h = (el: Element | null | undefined) => (el ? el.getBoundingClientRect().height : 0);
  const headH = h(root.querySelector('[data-part=head]')) + GAP;
  const titleH = h(root.querySelector('[data-part=doctitle]')) + GAP;
  const footH = h(root.querySelector('[data-part=foot]')) + GAP;
  const cap = contentH - footH;
  const blocks = [...root.querySelectorAll<HTMLElement>('[data-b]')];
  const pages: Frag[][] = [];
  let cur: Frag[] = [];
  let used = headH + titleH;
  const next = () => { pages.push(cur); cur = []; used = headH; };

  doc.blocks.forEach((block, b) => {
    const el = blocks[b];
    if (block.kind !== 'table') {
      const bh = h(el) + GAP;
      if (used + bh > cap && cur.length) next();
      cur.push({ b });
      used += bh;
      return;
    }
    fits[b] = fitTable(el);
    const titleBH = block.title ? h(el.querySelector('[data-part=title]')) : 0;
    const theadH = h(el.querySelector('[data-part=thead]'));
    const tfootH = block.foot ? h(el.querySelector('[data-part=tfoot]')) : 0;
    widths[b] = [...el.querySelectorAll('[data-part=thead] th')].map((th) => th.getBoundingClientRect().width);
    // Row heights from where each row starts: one layout, and no rounding builds up.
    const trs = el.querySelectorAll<HTMLElement>('[data-part=row]');
    const tops: number[] = [];
    trs.forEach((r) => tops.push(r.offsetTop));
    const end = trs.length ? trs[trs.length - 1].offsetTop + trs[trs.length - 1].offsetHeight : 0;
    const rowH = tops.map((t, k) => (k + 1 < tops.length ? tops[k + 1] : end) - t);
    const n = block.rows.length;
    if (n === 0) {
      const bh = titleBH + theadH + (rowH[0] ?? 24) + tfootH + GAP;
      if (used + bh > cap && cur.length) next();
      cur.push({ b, from: 0, to: 0, title: true, foot: true });
      used += bh;
      return;
    }
    let i = 0;
    let footDone = !block.foot;
    while (i < n) {
      const start = i;
      let bh = (start === 0 ? titleBH : 0) + theadH;
      if (used + bh + rowH[i] > cap && cur.length) { next(); continue; }
      bh += rowH[i++];
      while (i < n && used + bh + rowH[i] <= cap) bh += rowH[i++];
      let foot = false;
      if (i === n && block.foot) {
        if (used + bh + tfootH <= cap) { bh += tfootH; foot = true; footDone = true; }
        else if (i - start > 1) { i--; bh -= rowH[i]; }
      }
      cur.push({ b, from: start, to: i, title: start === 0, foot });
      used += bh + GAP;
      if (i < n) next();
    }
    if (!footDone) {
      next();
      cur.push({ b, from: n, to: n, title: false, foot: true });
      used += theadH + tfootH + GAP;
    }
  });
  if (cur.length || pages.length === 0) pages.push(cur);
  return { pages, widths, fits };
}

/** How many times the find text shows on each page, counting the same text the page highlights. */
function hitsPerPage(doc: ReportDoc, pages: Frag[][], find: string): number[] {
  if (!find) return pages.map(() => 0);
  const q = find.toLowerCase();
  const count = (t: string | null | undefined) => {
    if (!t) return 0;
    const s = t.toLowerCase();
    let n = 0;
    for (let i = s.indexOf(q); i >= 0; i = s.indexOf(q, i + q.length)) n++;
    return n;
  };
  return pages.map((p, i) => {
    let n = i === 0 ? count(doc.title) + count(doc.subtitle) : 0;
    for (const f of p) {
      const b = doc.blocks[f.b];
      if (b.kind === 'table') {
        if (f.title && b.title) n += count(b.title);
        b.columns.forEach((c) => { n += count(c.label); });
        for (let r = f.from ?? 0; r < (f.to ?? b.rows.length); r++) b.rows[r].forEach((c) => { n += count(cellText(c)); });
        if (f.foot && b.foot) b.foot.forEach((c) => { n += count(cellText(c)); });
      } else if (b.kind === 'heading' || b.kind === 'note') n += count(b.text);
      else if (b.kind === 'cards') b.items.forEach((c) => { n += count(c.value) + count(c.label); });
      else if (b.kind === 'kv' || b.kind === 'project') b.items.forEach(([k, v]) => { n += count(k) + count(cellText(v)); });
    }
    return n;
  });
}

const scrollParent = (el: HTMLElement | null) => {
  for (let p = el?.parentElement; p; p = p.parentElement) {
    const o = getComputedStyle(p).overflowY;
    if (o === 'auto' || o === 'scroll') return p;
  }
  return null;
};
const PAD = 22;
const PGAP = 18;

/**
 * The report as A4 pages. It measures the blocks once in a hidden copy and
 * then draws each page with its header, footer and page number.
 */
export const ReportPages = forwardRef<HTMLDivElement, {
  doc: ReportDoc; setup: PageSetup; meta: PageMeta; zoom: number; find?: string; onPages?: (n: number) => void;
  /** Where to draw small page pictures (the viewer's side list), the page shown now, and a click on one. */
  thumbHost?: HTMLElement | null; current?: number; onThumb?: (page: number) => void;
  /** Find: the match to show (counted over the whole report), and the number of matches. */
  hit?: number; onHits?: (n: number) => void;
}>(function ReportPages({ doc, setup, meta, zoom, find = '', onPages, thumbHost, current, onThumb, hit = 0, onHits }, ref) {
  const { dir } = useI18n();
  const measure = useRef<HTMLDivElement>(null);
  const own = useRef<HTMLDivElement | null>(null);
  const [laid, setLaid] = useState<{ doc: ReportDoc; pages: Frag[][]; widths: Record<number, number[]>; fits: Record<number, number> } | null>(null);
  // Pages laid out for the report before this one point at blocks it may not have.
  const pages = laid?.doc === doc ? laid.pages : null;
  const size = pageSize(setup.orientation);
  const m = marginPx(setup.margins);
  const z = zoom / 100;
  // Only the pages near the screen are drawn; the rest are empty sheets of the same size.
  const [range, setRange] = useState<[number, number]>([0, 4]);
  const [all, setAll] = useState(false);
  const [thumbRange, setThumbRange] = useState<[number, number]>([0, 12]);

  useLayoutEffect(() => {
    const el = measure.current;
    if (!el) return;
    let last = '';
    const run = () => {
      const result = paginate(el, doc, size.h - 2 * m);
      const key = result.pages.map((p) => p.map((f) => `${f.b}:${f.from}-${f.to}`).join(',')).join('|') + JSON.stringify(result.fits);
      if (key === last) return;
      last = key;
      setLaid({ doc, ...result });
      onPages?.(result.pages.length);
    };
    run();
    // A new window may still be loading its styles and fonts: measure again when they change the size.
    let frame = 0;
    const win = el.ownerDocument.defaultView ?? window;
    const again = () => { win.cancelAnimationFrame(frame); frame = win.requestAnimationFrame(run); };
    const ro = new win.ResizeObserver(again);
    [...el.children].forEach((c) => ro.observe(c));
    void el.ownerDocument.fonts.ready.then(again);
    return () => { ro.disconnect(); win.cancelAnimationFrame(frame); };
  }, [doc, size.h, size.w, m]); // eslint-disable-line react-hooks/exhaustive-deps

  // Which pages are on screen, from the scroll position (every sheet is the same height).
  useLayoutEffect(() => {
    const sc = scrollParent(own.current);
    if (!sc || !pages) return;
    const update = () => {
      const pitch = (size.h + PGAP) * z;
      const offset = own.current!.getBoundingClientRect().top - sc.getBoundingClientRect().top + sc.scrollTop;
      const top = sc.scrollTop - offset - PAD * z;
      const first = Math.max(0, Math.floor(top / pitch) - 1);
      const last = Math.min(pages.length - 1, Math.ceil((top + sc.clientHeight) / pitch) + 1);
      setRange((r) => (r[0] === first && r[1] === last ? r : [first, last]));
    };
    update();
    sc.addEventListener('scroll', update, { passive: true });
    const ro = new ResizeObserver(update);
    ro.observe(sc);
    return () => { sc.removeEventListener('scroll', update); ro.disconnect(); };
  }, [pages, size.h, z]);

  // Same for the page pictures in the side list.
  const THUMB = 140 / size.w;
  const thumbPitch = size.h * THUMB + 44;
  useLayoutEffect(() => {
    if (!thumbHost || !pages) return;
    const update = () => {
      const first = Math.max(0, Math.floor(thumbHost.scrollTop / thumbPitch) - 2);
      const last = Math.min(pages.length - 1, Math.ceil((thumbHost.scrollTop + thumbHost.clientHeight) / thumbPitch) + 2);
      setThumbRange((r) => (r[0] === first && r[1] === last ? r : [first, last]));
    };
    update();
    thumbHost.addEventListener('scroll', update, { passive: true });
    return () => thumbHost.removeEventListener('scroll', update);
  }, [thumbHost, pages, thumbPitch]);
  // Keep the page shown now in view in the side list.
  useEffect(() => {
    if (!thumbHost || !current) return;
    const top = (current - 1) * thumbPitch;
    if (top < thumbHost.scrollTop || top + thumbPitch > thumbHost.scrollTop + thumbHost.clientHeight) thumbHost.scrollTop = top - thumbPitch;
  }, [current, thumbHost, thumbPitch]);

  // Print and PDF ask for every page to be drawn for a moment (see output.ts).
  useEffect(() => {
    const el = own.current;
    if (!el) return;
    const on = (e: Event) => setAll((e as CustomEvent<boolean>).detail);
    el.addEventListener('rp-all', on);
    return () => el.removeEventListener('rp-all', on);
  }, []);
  useLayoutEffect(() => { if (own.current) own.current.dataset.all = all ? '1' : ''; }, [all, pages]);

  // Find: matches per page, so a match on a page not drawn yet can be reached.
  const perPage = useMemo(() => (pages ? hitsPerPage(doc, pages, find) : []), [doc, pages, find]);
  const total = perPage.reduce((a, b) => a + b, 0);
  useEffect(() => { onHits?.(total); }, [total]); // eslint-disable-line react-hooks/exhaustive-deps
  const target = useMemo(() => {
    if (!total) return null;
    let k = ((hit % total) + total) % total;
    for (let p = 0; p < perPage.length; p++) { if (k < perPage[p]) return { page: p, k }; k -= perPage[p]; }
    return null;
  }, [hit, total, perPage]);
  useLayoutEffect(() => {
    const el = own.current;
    if (!el || !target) return;
    el.querySelectorAll('mark.rp-hit.on').forEach((x) => x.classList.remove('on'));
    const sheet = el.querySelector<HTMLElement>(`[data-page="${target.page + 1}"]`);
    const mark = sheet?.querySelectorAll('mark.rp-hit')[target.k];
    if (mark) { mark.classList.add('on'); mark.scrollIntoView({ block: 'center' }); }
    else sheet?.scrollIntoView({ block: 'start' });
  }, [target, range]);

  const html = useMemo(() => doc.blocks.map((b) => (b.kind === 'table' ? { __html: tableHtml(b) } : null)), [doc]);

  const frag = (f: Frag, i: number, hits: string) => {
    const block = doc.blocks[f.b];
    return block.kind === 'table'
      ? <TableBlock key={i} block={block} from={f.from} to={f.to} title={f.title} foot={f.foot} find={hits} widths={laid?.widths[f.b]} fit={laid?.fits[f.b]} />
      : <BlockView key={i} block={block} find={hits} />;
  };

  const drawPage = (p: Frag[], i: number, hits: string) => (
    <div key={i} className="rp-page" data-page={i + 1} dir={dir} style={{ width: size.w, height: size.h, padding: m }}>
      <Head meta={meta} />
      {i === 0 && <Title doc={doc} find={hits} />}
      {p.map((f, j) => frag(f, j, hits))}
      <Foot meta={meta} page={i + 1} pages={pages!.length} />
    </div>
  );
  const blank = (i: number) => <div key={i} className="rp-page rp-blank" data-page={i + 1} style={{ width: size.w, height: size.h }} />;
  const near = (i: number) => all || (i >= range[0] && i <= range[1]) || target?.page === i;

  return (
    <>
      {thumbHost && pages && createPortal(
        pages.map((p, i) => (
          <button key={i} type="button" className={`rp-thumb ${current === i + 1 ? 'on' : ''}`} onClick={() => onThumb?.(i + 1)} style={{ height: thumbPitch - 10 }}>
            <span className="rp-thumb-page" style={{ width: size.w * THUMB, height: size.h * THUMB }}>
              {i >= thumbRange[0] && i <= thumbRange[1] && <span style={{ zoom: THUMB, display: 'block' }}>{drawPage(p, i, '')}</span>}
            </span>
            <span className="rp-thumb-no">{i + 1}</span>
          </button>
        )),
        thumbHost,
      )}
      <div ref={measure} className="rp-measure" dir={dir} aria-hidden="true" style={{ width: size.w - 2 * m }}>
        <Head meta={meta} />
        <Title doc={doc} find="" />
        {doc.blocks.map((b, i) => (b.kind === 'table'
          ? <div key={i} data-b={i} dangerouslySetInnerHTML={html[i]!} />
          : <div key={i} data-b={i}><BlockView block={b} find="" /></div>))}
        <Foot meta={meta} page={1} pages={1} />
      </div>
      <div ref={(el) => { own.current = el; if (typeof ref === 'function') ref(el); else if (ref) ref.current = el; }} className="rp-pages" style={{ zoom: z }}>
        {(pages ?? []).map((p, i) => (near(i) ? drawPage(p, i, find) : blank(i)))}
      </div>
    </>
  );
});
