import { createContext, useCallback, useContext, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { useI18n } from '../../lib/i18n';
import { Button, Spinner } from '../../ui/controls';
import { Icon, type IconName } from '../../ui/Icon';
import { Dialog, useHost } from '../../ui/popups';
import { defaults, type Values } from './defs';
import { findReport, missing, ReportFilters, useCatalog, useMeta, useReportCtx, useReportDoc, useReportOutput } from './common';
import { pageSize, ReportPages, type PageSetup } from './Pages';

type Open = (key: string, values?: Values) => void;
const ViewerContext = createContext<Open>(() => {});

/** Opens a report in its own viewer window: `useReportViewer()('engineer-profile', { engineer: '12' })`. */
export const useReportViewer = () => useContext(ViewerContext);

export function ReportViewerProvider({ children }: { children: ReactNode }) {
  const [open, setOpen] = useState<{ key: string; values?: Values; n: number }[]>([]);
  const show = useCallback<Open>((key, values) => setOpen((o) => [...o, { key, values, n: (o.at(-1)?.n ?? 0) + 1 }]), []);
  return (
    <ViewerContext.Provider value={show}>
      {children}
      {open.map((o) => <ReportViewer key={o.n} reportKey={o.key} initial={o.values} onClose={() => setOpen((all) => all.filter((x) => x.n !== o.n))} />)}
    </ViewerContext.Provider>
  );
}

/**
 * The standalone report viewer: a window of its own with the report's pages,
 * page pictures to jump with, zoom, find, page setup, print, PDF and Excel,
 * and the report's filters at the side to change and show again.
 */
export function ReportViewer({ reportKey, initial, onClose }: { reportKey: string; initial?: Values; onClose: () => void }) {
  const ctx = useReportCtx();
  const def = findReport(useCatalog(ctx), reportKey);
  const L = (x: { ku: string; en: string }) => ctx.w(x.ku, x.en);
  if (!def) return null;
  return (
    <Dialog large modeless bare icon="chart" title={L(def.name)} onClose={onClose}>
      <ViewerBody reportKey={reportKey} initial={initial} />
    </Dialog>
  );
}

function ViewerBody({ reportKey, initial }: { reportKey: string; initial?: Values }) {
  const ctx = useReportCtx();
  const { number } = useI18n();
  const { win } = useHost();
  const def = findReport(useCatalog(ctx), reportKey)!;
  const meta = useMeta();
  const out = useReportOutput();
  const [values, setValues] = useState<Values>(() => defaults(def, initial));
  const [run, setRun] = useState(() => (missing(def, defaults(def, initial)).length ? 0 : 1));
  const { doc, loading, error } = useReportDoc(def, values, run, ctx);
  const [setup, setSetup] = useState<PageSetup>({ orientation: 'portrait', margins: 'normal' });
  const [zoom, setZoom] = useState(100);
  const [fit, setFit] = useState<'width' | 'page' | null>('width');
  const [pages, setPages] = useState(0);
  const [current, setCurrent] = useState(1);
  const [find, setFind] = useState('');
  const [hit, setHit] = useState(0);
  const [hits, setHits] = useState(0);
  const [showParams, setShowParams] = useState(() => run === 0);
  const [showThumbs, setShowThumbs] = useState(true);
  const [thumbHost, setThumbHost] = useState<HTMLDivElement | null>(null);
  const stage = useRef<HTMLDivElement>(null);
  const pagesRef = useRef<HTMLDivElement>(null);
  const L = (x: { ku: string; en: string }) => ctx.w(x.ku, x.en);
  const size = pageSize(setup.orientation);

  // The report's own page shape, each time a new report comes.
  useEffect(() => { if (doc) setSetup((s) => ({ ...s, orientation: doc.orientation ?? 'portrait' })); }, [doc]);

  // Fit to width or to a whole page as the window changes size.
  useLayoutEffect(() => {
    const el = stage.current;
    if (!el || !fit) return;
    const apply = () => {
      const byWidth = ((el.clientWidth - 48) / size.w) * 100;
      const byPage = ((el.clientHeight - 40) / size.h) * 100;
      setZoom(Math.max(25, Math.min(200, Math.floor(fit === 'width' ? byWidth : Math.min(byWidth, byPage)))));
    };
    apply();
    win.addEventListener('resize', apply);
    return () => win.removeEventListener('resize', apply);
  }, [fit, size.w, size.h, win, showThumbs, showParams]);

  const go = (n: number) => {
    const p = Math.max(1, Math.min(pages, n));
    pagesRef.current?.querySelector(`[data-page="${p}"]`)?.scrollIntoView({ block: 'start' });
    setCurrent(p);
  };
  const onScroll = () => {
    const el = stage.current;
    const list = pagesRef.current?.querySelectorAll<HTMLElement>('.rp-page');
    if (!el || !list?.length) return;
    const top = el.getBoundingClientRect().top + 40;
    let n = 1;
    list.forEach((p, i) => { if (p.getBoundingClientRect().top <= top) n = i + 1; });
    setCurrent(n);
  };

  // Find: count the matches and move between them.
  useEffect(() => {
    const marks = pagesRef.current?.querySelectorAll('mark.rp-hit') ?? [];
    setHits(marks.length);
    setHit(0);
  }, [find, doc, pages]);
  useEffect(() => {
    const marks = [...(pagesRef.current?.querySelectorAll('mark.rp-hit') ?? [])];
    marks.forEach((m, i) => m.classList.toggle('on', i === hit));
    marks[hit]?.scrollIntoView({ block: 'center' });
  }, [hit, hits]);

  const show = () => { setRun((r) => r + 1); };
  const tool = (icon: IconName, label: string, onClick: () => void, opts: { disabled?: boolean; pressed?: boolean; tone?: string } = {}) => (
    <button type="button" className={`rv-tool ${opts.pressed ? 'pressed' : ''}`} disabled={opts.disabled} onClick={onClick} title={label}>
      <Icon name={icon} size={18} className={opts.tone ? `c-${opts.tone}` : undefined} /><span>{label}</span>
    </button>
  );
  const zoomTo = (z: number) => { setFit(null); setZoom(Math.max(25, Math.min(200, z))); };
  const noDoc = !doc || loading;

  return (
    <div className="rv" onKeyDown={(e) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'p') { e.preventDefault(); void out.print(pagesRef.current, setup); }
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'f') { e.preventDefault(); (e.currentTarget.querySelector('.rv-find input') as HTMLInputElement | null)?.focus(); }
      if (e.key === 'F5') { e.preventDefault(); show(); }
    }}>
      <div className="rv-bar">
        <div className="rv-group">
          {tool('print', ctx.w('چاپکردن', 'Print'), () => void out.print(pagesRef.current, setup), { disabled: noDoc })}
          {tool('pdf', 'PDF', () => void out.pdf(pagesRef.current, doc), { disabled: noDoc, tone: 'red' })}
          {tool('excel', 'Excel', () => void out.excel(doc), { disabled: noDoc, tone: 'green' })}
          {tool('refresh', ctx.w('نوێکردنەوە', 'Refresh'), show, { disabled: missing(def, values).length > 0 })}
        </div>
        <div className="rv-group">
          {tool('chevr', ctx.w('یەکەم', 'First'), () => go(1), { disabled: current <= 1 })}
          <div className="rv-pageno">
            <input aria-label={ctx.w('پەڕە', 'Page')} className="ltr" value={current} onChange={(e) => go(Number(e.target.value) || 1)} />
            <span>/ {pages || 0}</span>
          </div>
          {tool('chevl', ctx.w('کۆتایی', 'Last'), () => go(pages), { disabled: current >= pages })}
        </div>
        <div className="rv-group">
          {tool('zoomout', ctx.w('بچووکتر', 'Zoom out'), () => zoomTo(zoom - 10))}
          <span className="rv-zoom ltr">{zoom}%</span>
          {tool('zoomin', ctx.w('گەورەتر', 'Zoom in'), () => zoomTo(zoom + 10))}
          {tool('fit', ctx.w('پانی پەڕە', 'Page width'), () => setFit('width'), { pressed: fit === 'width' })}
          {tool('doc', ctx.w('پەڕەی تەواو', 'Whole page'), () => setFit('page'), { pressed: fit === 'page' })}
        </div>
        <div className="rv-group">
          {tool('doc', ctx.w('ستوونی', 'Portrait'), () => setSetup({ ...setup, orientation: 'portrait' }), { pressed: setup.orientation === 'portrait' })}
          {tool('rotate', ctx.w('ئاسۆیی', 'Landscape'), () => setSetup({ ...setup, orientation: 'landscape' }), { pressed: setup.orientation === 'landscape' })}
          {tool('columns', setup.margins === 'narrow' ? ctx.w('پەراوێزی تەسک', 'Narrow margins') : ctx.w('پەراوێزی ئاسایی', 'Normal margins'), () => setSetup({ ...setup, margins: setup.margins === 'narrow' ? 'normal' : 'narrow' }), { pressed: setup.margins === 'narrow' })}
        </div>
        <span className="grow" />
        <div className="rv-find">
          <Icon name="search" size={15} />
          <input value={find} onChange={(e) => setFind(e.target.value)} placeholder={ctx.w('گەڕان لە ڕاپۆرت', 'Find in report')}
            onKeyDown={(e) => { if (e.key === 'Enter' && hits) setHit((h) => (e.shiftKey ? (h - 1 + hits) % hits : (h + 1) % hits)); }} />
          {find && <span className="muted small ltr">{hits ? `${hit + 1}/${hits}` : '0'}</span>}
          <button type="button" aria-label="↑" disabled={!hits} onClick={() => setHit((h) => (h - 1 + hits) % hits)}><span className="flip-v"><Icon name="chevd" size={14} /></span></button>
          <button type="button" aria-label="↓" disabled={!hits} onClick={() => setHit((h) => (h + 1) % hits)}><Icon name="chevd" size={14} /></button>
        </div>
        <div className="rv-group">
          {tool('grid', ctx.w('پەڕەکان', 'Pages'), () => setShowThumbs(!showThumbs), { pressed: showThumbs })}
          {tool('filter', ctx.w('فلتەر', 'Filters'), () => setShowParams(!showParams), { pressed: showParams })}
        </div>
      </div>

      <div className="rv-main">
        {showThumbs && <div className="rv-thumbs" ref={setThumbHost} />}
        <div className="rv-stage" ref={stage} onScroll={onScroll}>
          {doc && <ReportPages ref={pagesRef} doc={doc} setup={setup} meta={meta} zoom={zoom} find={find.trim()} onPages={setPages}
            thumbHost={showThumbs ? thumbHost : null} current={current} onThumb={go} />}
          {(loading || error || !doc) && (
            <div className="rv-state">
              {loading ? <Spinner size={28} /> : error ? <span className="c-red">{error}</span>
                : <span className="muted">{missing(def, values).length ? ctx.w('فلتەرەکان پڕ بکەرەوە و پیشاندان دابگرە', 'Fill in the filters and press Show') : ''}</span>}
            </div>
          )}
        </div>
        {showParams && (
          <aside className="rv-params">
            <div className="pane-title"><span className="grow">{L(def.name)}</span></div>
            <p className="muted small" style={{ margin: '0 12px 8px' }}>{L(def.hint)}</p>
            <div className="col rv-fields"><ReportFilters def={def} values={values} onValues={setValues} ctx={ctx} /></div>
            <div style={{ padding: 12 }}><Button variant="primary" icon="eye" style={{ width: '100%' }} disabled={missing(def, values).length > 0 || loading} onClick={show}>{ctx.w('پیشاندان', 'Show')}</Button></div>
          </aside>
        )}
      </div>
      <div className="rv-status">
        <span>{ctx.w('پەڕەی', 'Page')} {number(current)} {ctx.w('لە', 'of')} {number(pages)}</span>
        {doc && <span className="muted">{doc.title}</span>}
        <span className="grow" />
        {out.busy && <><Spinner size={14} /><span>{out.busy}</span></>}
      </div>
    </div>
  );
}
