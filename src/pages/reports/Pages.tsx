import { Fragment, forwardRef, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { useI18n } from '../../lib/i18n';
import { Icon } from '../../ui/Icon';
import { cellObj, cellText, type Block, type Cell, type Column, type ReportDoc } from './model';

export type PageSetup = { orientation: 'portrait' | 'landscape'; margins: 'normal' | 'narrow' | 'wide' };
export type PageMeta = { date: string; preparedBy: string; dateLabel: string; preparedLabel: string; pageWord: string; ofWord: string };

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
  return <Tag className={cls || undefined}>{hl(cellText(c), find)}</Tag>;
}

function TableBlock({ block, from = 0, to, title = true, foot = true, find, measure }: {
  block: Extract<Block, { kind: 'table' }>; from?: number; to?: number; title?: boolean; foot?: boolean; find: string; measure?: boolean;
}) {
  const rows = block.rows.slice(from, to ?? block.rows.length);
  return (
    <div className="rp-block" data-part="table">
      {title && block.title && <h4 data-part="title">{hl(block.title, find)}</h4>}
      <table className="rp-t">
        {block.columns.some((c) => c.width) && <colgroup>{block.columns.map((c, i) => <col key={i} style={{ width: c.width }} />)}</colgroup>}
        <thead data-part="thead"><tr>{block.columns.map((c, i) => <th key={i} className={c.kind === 'num' ? 'n' : undefined}>{hl(c.label, find)}</th>)}</tr></thead>
        <tbody>
          {rows.map((r, i) => <tr key={from + i} data-part={measure ? 'row' : undefined}>{block.columns.map((c, j) => <CellView key={j} c={r[j]} col={c} find={find} />)}</tr>)}
          {block.rows.length === 0 && <tr data-part={measure ? 'row' : undefined}><td colSpan={block.columns.length} className="rp-empty">{block.empty ?? '—'}</td></tr>}
        </tbody>
        {foot && block.foot && <tfoot data-part="tfoot"><tr>{block.columns.map((c, j) => <CellView key={j} c={block.foot![j]} col={c} find={find} />)}</tr></tfoot>}
      </table>
    </div>
  );
}

function BlockView({ block, find }: { block: Block; find: string }) {
  switch (block.kind) {
    case 'heading': return <h4 className="rp-block">{hl(block.text, find)}</h4>;
    case 'note': return <p className="rp-block rp-note">{hl(block.text, find)}</p>;
    case 'sign': return <div className="rp-block rp-sign">{block.labels.map((l) => <span key={l}>{l}: ______________</span>)}</div>;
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

function Foot({ doc, meta, page, pages }: { doc: ReportDoc; meta: PageMeta; page: number; pages: number }) {
  return <div className="rp-foot" data-part="foot"><span>KEU · {doc.title}</span><span>{meta.pageWord} {page} {meta.ofWord} {pages}</span></div>;
}

/** Splits the blocks into pages by measuring them at the page's content width. */
function paginate(root: HTMLElement, doc: ReportDoc, contentH: number): Frag[][] {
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
    const titleBH = block.title ? h(el.querySelector('[data-part=title]')) : 0;
    const theadH = h(el.querySelector('[data-part=thead]'));
    const tfootH = block.foot ? h(el.querySelector('[data-part=tfoot]')) : 0;
    const rowH = [...el.querySelectorAll('[data-part=row]')].map((r) => h(r));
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
  return pages;
}

/**
 * The report as A4 pages. It measures the blocks once in a hidden copy and
 * then draws each page with its header, footer and page number.
 */
export const ReportPages = forwardRef<HTMLDivElement, {
  doc: ReportDoc; setup: PageSetup; meta: PageMeta; zoom: number; find?: string; onPages?: (n: number) => void;
  /** Where to draw small page pictures (the viewer's side list), the page shown now, and a click on one. */
  thumbHost?: HTMLElement | null; current?: number; onThumb?: (page: number) => void;
}>(function ReportPages({ doc, setup, meta, zoom, find = '', onPages, thumbHost, current, onThumb }, ref) {
  const { dir } = useI18n();
  const measure = useRef<HTMLDivElement>(null);
  const [pages, setPages] = useState<Frag[][] | null>(null);
  const size = pageSize(setup.orientation);
  const m = marginPx(setup.margins);

  useLayoutEffect(() => {
    if (!measure.current) return;
    const result = paginate(measure.current, doc, size.h - 2 * m);
    setPages(result);
    onPages?.(result.length);
  }, [doc, size.h, size.w, m]); // eslint-disable-line react-hooks/exhaustive-deps

  const frag = (f: Frag, i: number, hits: string) => {
    const block = doc.blocks[f.b];
    return block.kind === 'table'
      ? <TableBlock key={i} block={block} from={f.from} to={f.to} title={f.title} foot={f.foot} find={hits} />
      : <BlockView key={i} block={block} find={hits} />;
  };

  const drawPage = (p: Frag[], i: number, hits: string) => (
    <div key={i} className="rp-page" data-page={i + 1} dir={dir} style={{ width: size.w, height: size.h, padding: m }}>
      <Head meta={meta} />
      {i === 0 && <Title doc={doc} find={hits} />}
      {p.map((f, j) => frag(f, j, hits))}
      <Foot doc={doc} meta={meta} page={i + 1} pages={pages!.length} />
    </div>
  );
  const THUMB = 140 / size.w;

  return (
    <>
      {thumbHost && pages && createPortal(
        pages.map((p, i) => (
          <button key={i} type="button" className={`rp-thumb ${current === i + 1 ? 'on' : ''}`} onClick={() => onThumb?.(i + 1)}>
            {pages.length <= 120
              ? <span className="rp-thumb-page" style={{ width: size.w * THUMB, height: size.h * THUMB }}><span style={{ zoom: THUMB, display: 'block' }}>{drawPage(p, i, '')}</span></span>
              : <span className="rp-thumb-page" style={{ width: size.w * THUMB, height: size.h * THUMB }} />}
            <span className="rp-thumb-no">{i + 1}</span>
          </button>
        )),
        thumbHost,
      )}
      <div ref={measure} className="rp-measure" dir={dir} aria-hidden="true" style={{ width: size.w - 2 * m }}>
        <Head meta={meta} />
        <Title doc={doc} find="" />
        {doc.blocks.map((b, i) => <div key={i} data-b={i}>{b.kind === 'table' ? <TableBlock block={b} find="" measure /> : <BlockView block={b} find="" />}</div>)}
        <Foot doc={doc} meta={meta} page={1} pages={1} />
      </div>
      <div ref={ref} className="rp-pages" style={{ zoom: zoom / 100 }}>
        {(pages ?? []).map((p, i) => drawPage(p, i, find))}
      </div>
    </>
  );
});
