import { createContext, useCallback, useContext, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { useI18n } from '../../lib/i18n';
import { useLookups } from '../../lib/lookups';
import type { LookupType } from '../../lib/types';
import { Button, Spinner } from '../../ui/controls';
import { RibbonButton, RibbonColumn, RibbonGroup, RibbonSmall } from '../../shell/ribbon';
import { Icon } from '../../ui/Icon';
import { Dialog, useHost } from '../../ui/popups';
import { defaults, type Values } from './defs';
import { findReport, keepOrientation, missing, orientationOf, ReportFilters, useCatalog, useMeta, useReportCtx, useReportDoc, useReportOutput } from './common';
import { pageSize, ReportPages, type PageSetup } from './Pages';
import { gridDef, isGridKey } from './gridReport';

type Open = (key: string, values?: Values) => void;
type Fit = 'width' | 'page' | null;
const ZMIN = 10;
const ZMAX = 400;
const STEPS = [10, 25, 50, 75, 100, 125, 150, 200, 300, 400];
/** Lists whose names appear in reports. */
const PRINTED_LISTS: LookupType[] = ['branches', 'cities', 'nationalities', 'universities', 'fields', 'engineer-ranks', 'work-types', 'bureau-types', 'bureau-statuses', 'project-types', 'project-statuses', 'payment-types'];

/** Zoom percent you can type, with a list of common sizes and the two fits. */
function ZoomBox({ zoom, fit, onZoom, onFit, t }: { zoom: number; fit: Fit; onZoom: (z: number) => void; onFit: (f: Fit) => void; t: (ku: string, en: string) => string }) {
  const [text, setText] = useState<string | null>(null);
  const [open, setOpen] = useState<{ top: number; left: number } | null>(null);
  const box = useRef<HTMLDivElement>(null);
  const toggle = () => { const r = box.current?.getBoundingClientRect(); setOpen(open || !r ? null : { top: r.bottom + 3, left: r.left }); };
  const commit = () => { const n = parseInt(text ?? '', 10); if (n) onZoom(n); setText(null); };
  return (
    <div className="rv-zoombox" ref={box} onBlur={(e) => { if (!e.currentTarget.contains(e.relatedTarget as Node)) { setOpen(null); commit(); } }}>
      <input className="ltr" aria-label={t('ئاستی گەورەکردن', 'Zoom level')} value={text ?? `${zoom}%`}
        onFocus={(e) => e.target.select()} onChange={(e) => setText(e.target.value)}
        onKeyDown={(e) => { if (e.key === 'Enter') { commit(); (e.target as HTMLInputElement).select(); } if (e.key === 'ArrowDown' && !open) toggle(); if (e.key === 'Escape') { setText(null); setOpen(null); } }} />
      <button type="button" aria-label={t('ئاستەکان', 'Levels')} onClick={toggle}><Icon name="chevd" size={13} /></button>
      {open && (
        <div className="rv-zoomlist" role="listbox" style={{ top: open.top, left: open.left }}>
          <button type="button" className={fit === 'page' ? 'on' : ''} onClick={() => { onFit('page'); setOpen(null); }}><Icon name="fitpage" size={14} />{t('پەڕەی تەواو', 'Whole page')}</button>
          <button type="button" className={fit === 'width' ? 'on' : ''} onClick={() => { onFit('width'); setOpen(null); }}><Icon name="fitwidth" size={14} />{t('پانی پەڕە', 'Page width')}</button>
          <hr />
          {[...STEPS].reverse().map((z) => (
            <button type="button" key={z} className={!fit && zoom === z ? 'on' : ''} onClick={() => { onZoom(z); setOpen(null); }}><span className="ltr">{z}%</span></button>
          ))}
        </div>
      )}
    </div>
  );
}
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
  const catalog = useCatalog(ctx);
  const def = isGridKey(reportKey) ? gridDef(reportKey) : findReport(catalog, reportKey);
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
  const { number, dir } = useI18n();
  const { win } = useHost();
  const catalog = useCatalog(ctx);
  const [def] = useState(() => (isGridKey(reportKey) ? gridDef(reportKey) : findReport(catalog, reportKey))!);
  const meta = useMeta();
  const out = useReportOutput();
  const [values, setValues] = useState<Values>(() => defaults(def, initial));
  const [run, setRun] = useState(() => (missing(def, defaults(def, initial)).length ? 0 : 1));
  const { doc, loading, error } = useReportDoc(def, values, run, ctx);
  // English reports: list entries without an English name print in Kurdish (round C).
  const { lang } = useI18n();
  const lookupLists = useLookups();
  const [hideGaps, setHideGaps] = useState(false);
  const englishGaps = lang === 'en' && lookupLists.ready
    ? PRINTED_LISTS.reduce((n, type) => n + lookupLists.list(type).filter((e) => !e.name_en || !e.name_en.trim()).length, 0)
    : 0;
  const [setup, setSetup] = useState<PageSetup>({ orientation: 'portrait', margins: 'normal' });
  const [zoom, setZoom] = useState(100);
  const [fit, setFit] = useState<Fit>('page');
  const [pageText, setPageText] = useState<string | null>(null);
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

  // The page shape this person chose for the report, else the report's own.
  useEffect(() => { if (doc && def) setSetup((s) => ({ ...s, orientation: orientationOf(def.key, doc) })); }, [doc]); // eslint-disable-line react-hooks/exhaustive-deps
  const turn = (orientation: PageSetup['orientation']) => { setSetup({ ...setup, orientation }); if (def) keepOrientation(def.key, orientation); };

  // Fit to width or to a whole page whenever the page area changes size.
  useLayoutEffect(() => {
    const el = stage.current;
    if (!el || !fit) return;
    const apply = () => {
      const byWidth = ((el.clientWidth - 44) / size.w) * 100;
      const byPage = ((el.clientHeight - 44) / size.h) * 100;
      setZoom(Math.max(ZMIN, Math.min(ZMAX, Math.floor(fit === 'width' ? byWidth : Math.min(byWidth, byPage)))));
    };
    apply();
    const ro = new (win as typeof window).ResizeObserver(apply);
    ro.observe(el);
    return () => ro.disconnect();
  }, [fit, size.w, size.h, win]);

  const go = (n: number) => {
    const p = Math.max(1, Math.min(pages, n));
    pagesRef.current?.querySelector(`[data-page="${p}"]`)?.scrollIntoView({ block: 'start' });
    setCurrent(p);
  };
  const onScroll = () => {
    const el = stage.current;
    const list = pagesRef.current;
    if (!el || !list || !pages) return;
    const z = zoom / 100;
    const offset = list.getBoundingClientRect().top - el.getBoundingClientRect().top + el.scrollTop + 22 * z;
    const n = Math.floor((el.scrollTop + 40 - offset) / ((size.h + 18) * z)) + 1;
    setCurrent(Math.max(1, Math.min(pages, n)));
  };

  useEffect(() => { setHit(0); }, [find, doc]);

  // Opened with auto (the PDF or Print button of a list): save or print once the pages are drawn.
  const auto = useRef(initial?.auto ?? '');
  useEffect(() => {
    if (!auto.current || !doc || loading || pages === 0) return;
    const what = auto.current;
    auto.current = '';
    const id = win.setTimeout(() => { if (what === 'pdf') void out.pdf(pagesRef.current, doc); else if (what === 'print') void out.print(pagesRef.current, setup); }, 150);
    return () => win.clearTimeout(id);
  }, [doc, loading, pages]); // eslint-disable-line react-hooks/exhaustive-deps

  const show = () => { setRun((r) => r + 1); };
  const zoomTo = (z: number) => { setFit(null); setZoom(Math.max(ZMIN, Math.min(ZMAX, Math.round(z)))); };
  const step = (dir: 1 | -1) => {
    const next = dir > 0 ? STEPS.find((z) => z > zoom) : [...STEPS].reverse().find((z) => z < zoom);
    zoomTo(next ?? (dir > 0 ? ZMAX : ZMIN));
  };
  const noDoc = !doc || loading;
  const rtl = dir === 'rtl';
  const t = ctx.w;
  const margin = (m: PageSetup['margins'], label: string) => (
    <RibbonSmall icon="margins" label={label} pressed={setup.margins === m} onClick={() => setSetup({ ...setup, margins: m })} />
  );

  return (
    <div className="rv" onKeyDown={(e) => {
      const mod = e.ctrlKey || e.metaKey;
      const typing = (e.target as HTMLElement).tagName === 'INPUT';
      if (mod && e.key.toLowerCase() === 'p') { e.preventDefault(); void out.print(pagesRef.current, setup); }
      else if (mod && e.key.toLowerCase() === 'f') { e.preventDefault(); (e.currentTarget.querySelector('.rv-find input') as HTMLInputElement | null)?.focus(); }
      else if (mod && (e.key === '=' || e.key === '+')) { e.preventDefault(); step(1); }
      else if (mod && e.key === '-') { e.preventDefault(); step(-1); }
      else if (mod && e.key === '0') { e.preventDefault(); zoomTo(100); }
      else if (e.key === 'F5') { e.preventDefault(); show(); }
      else if (!typing && e.key === 'PageDown') { e.preventDefault(); go(current + 1); }
      else if (!typing && e.key === 'PageUp') { e.preventDefault(); go(current - 1); }
      else if (!typing && mod && e.key === 'Home') { e.preventDefault(); go(1); }
      else if (!typing && mod && e.key === 'End') { e.preventDefault(); go(pages); }
    }}>
      <div className="ribbon rv-ribbon" role="toolbar">
        <RibbonGroup label={t('چاپ و هەناردن', 'Print and export')}>
          <RibbonButton icon="print" label={t('چاپکردن', 'Print')} shortcut="Ctrl+P" disabled={noDoc} onClick={() => void out.print(pagesRef.current, setup)} />
          <RibbonColumn>
            <RibbonSmall icon="pdf" tone="red" label={t('پاشەکەوت وەک PDF', 'Save as PDF')} disabled={noDoc} onClick={() => void out.pdf(pagesRef.current, doc)} />
            <RibbonSmall icon="excel" tone="green" label={t('هەناردن بۆ Excel', 'Export to Excel')} disabled={noDoc} onClick={() => void out.excel(doc)} />
            <RibbonSmall icon="refresh" tone="blue" label={t('نوێکردنەوە', 'Refresh')} shortcut="F5" disabled={missing(def, values).length > 0} onClick={show} />
          </RibbonColumn>
        </RibbonGroup>

        <RibbonGroup label={t('پەڕەکان', 'Pages')}>
          <div className="rv-nav">
            <div className="rv-nav-row">
              <button type="button" className="rv-ibtn" title={t('یەکەم پەڕە', 'First page')} disabled={current <= 1} onClick={() => go(1)}><Icon name={rtl ? 'last' : 'first'} /></button>
              <button type="button" className="rv-ibtn" title={t('پەڕەی پێشوو', 'Previous page')} disabled={current <= 1} onClick={() => go(current - 1)}><Icon name={rtl ? 'next' : 'prev'} /></button>
              <input aria-label={t('پەڕە', 'Page')} className="rv-num ltr" value={pageText ?? String(current)}
                onFocus={(e) => e.target.select()} onChange={(e) => setPageText(e.target.value.replace(/[^0-9]/g, ''))}
                onBlur={() => setPageText(null)} onKeyDown={(e) => { if (e.key === 'Enter') { go(Number(pageText) || current); setPageText(null); } }} />
              <button type="button" className="rv-ibtn" title={t('پەڕەی دواتر', 'Next page')} disabled={current >= pages} onClick={() => go(current + 1)}><Icon name={rtl ? 'prev' : 'next'} /></button>
              <button type="button" className="rv-ibtn" title={t('دوایین پەڕە', 'Last page')} disabled={current >= pages} onClick={() => go(pages)}><Icon name={rtl ? 'first' : 'last'} /></button>
            </div>
            <span className="rv-nav-of">{t('لە کۆی', 'of')} {number(pages)} {t('پەڕە', 'pages')}</span>
          </div>
          <RibbonButton icon="sidebar" label={t('وێنۆچکە', 'Thumbnails')} pressed={showThumbs} onClick={() => setShowThumbs(!showThumbs)} />
        </RibbonGroup>

        <RibbonGroup label={t('گەورەکردن', 'Zoom')}>
          <div className="rv-nav">
            <div className="rv-nav-row">
              <button type="button" className="rv-ibtn" title={`${t('بچووکتر', 'Zoom out')} (Ctrl+-)`} disabled={zoom <= ZMIN} onClick={() => step(-1)}><Icon name="zoomout" /></button>
              <ZoomBox zoom={zoom} fit={fit} onZoom={zoomTo} onFit={setFit} t={t} />
              <button type="button" className="rv-ibtn" title={`${t('گەورەتر', 'Zoom in')} (Ctrl++)`} disabled={zoom >= ZMAX} onClick={() => step(1)}><Icon name="zoomin" /></button>
            </div>
          </div>
          <RibbonColumn>
            <RibbonSmall icon="fitpage" label={t('پەڕەی تەواو', 'Whole page')} pressed={fit === 'page'} onClick={() => setFit('page')} />
            <RibbonSmall icon="fitwidth" label={t('پانی پەڕە', 'Page width')} pressed={fit === 'width'} onClick={() => setFit('width')} />
            <RibbonSmall icon="actual" label={t('قەبارەی ڕاستی', 'Actual size')} shortcut="Ctrl+0" pressed={!fit && zoom === 100} onClick={() => zoomTo(100)} />
          </RibbonColumn>
        </RibbonGroup>

        <RibbonGroup label={t('ڕێکخستنی پەڕە', 'Page setup')}>
          <RibbonButton icon="portrait" label={t('ستوونی', 'Portrait')} pressed={setup.orientation === 'portrait'} onClick={() => turn('portrait')} />
          <RibbonButton icon="landscape" label={t('ئاسۆیی', 'Landscape')} pressed={setup.orientation === 'landscape'} onClick={() => turn('landscape')} />
          <RibbonColumn>
            {margin('normal', t('پەراوێزی ئاسایی', 'Normal margins'))}
            {margin('narrow', t('پەراوێزی تەسک', 'Narrow margins'))}
            {margin('wide', t('پەراوێزی پان', 'Wide margins'))}
          </RibbonColumn>
        </RibbonGroup>

        <RibbonGroup label={t('گەڕان', 'Find')}>
          <div className="rv-nav">
            <div className="rv-find">
              <Icon name="search" size={15} />
              <input value={find} onChange={(e) => setFind(e.target.value)} placeholder={t('گەڕان لە ڕاپۆرت', 'Find in report')}
                onKeyDown={(e) => { if (e.key === 'Enter' && hits) setHit((h) => (e.shiftKey ? (h - 1 + hits) % hits : (h + 1) % hits)); if (e.key === 'Escape') setFind(''); }} />
              {find && <button type="button" aria-label={t('سڕینەوە', 'Clear')} onClick={() => setFind('')}><Icon name="x" size={13} /></button>}
            </div>
            <div className="rv-nav-row">
              <button type="button" className="rv-ibtn" title={t('پێشوو', 'Previous')} disabled={!hits} onClick={() => setHit((h) => (h - 1 + hits) % hits)}><span className="flip-v"><Icon name="chevd" /></span></button>
              <button type="button" className="rv-ibtn" title={t('دواتر', 'Next')} disabled={!hits} onClick={() => setHit((h) => (h + 1) % hits)}><Icon name="chevd" /></button>
              <span className="rv-nav-of ltr-num">{find ? (hits ? `${number(hit + 1)} / ${number(hits)}` : t('هیچ نەدۆزرایەوە', 'No matches')) : ''}</span>
            </div>
          </div>
        </RibbonGroup>

        {def.filters.length > 0 && (
          <RibbonGroup label={t('ڕاپۆرت', 'Report')}>
            <RibbonButton icon="filter" label={t('فلتەرەکان', 'Filters')} pressed={showParams} onClick={() => setShowParams(!showParams)} />
          </RibbonGroup>
        )}
      </div>

      {englishGaps > 0 && !hideGaps && (
        <div className="rv-warn">
          <Icon name="globe" size={15} />
          <span className="grow">{englishGaps} names in the lists (fields, cities, universities...) have no English name yet, so they print in Kurdish. Fill them in at Admin &gt; Lists (the Suggest button fills most of them).</span>
          <button type="button" className="rv-ibtn" title="Close" onClick={() => setHideGaps(true)}><Icon name="x" size={13} /></button>
        </div>
      )}
      <div className="rv-main">
        {showThumbs && <div className="rv-thumbs" ref={setThumbHost} />}
        <div className="rv-stage" ref={stage} onScroll={onScroll}>
          {doc && <ReportPages ref={pagesRef} doc={doc} setup={setup} meta={meta} zoom={zoom} find={find.trim()} onPages={setPages}
            thumbHost={showThumbs ? thumbHost : null} current={current} onThumb={go} hit={hit} onHits={setHits} />}
          {(loading || error || !doc) && (
            <div className="rv-state">
              {loading ? <Spinner size={28} /> : error ? <span className="c-red">{error}</span>
                : <span className="muted">{missing(def, values).length ? ctx.w('فلتەرەکان پڕ بکەرەوە و پیشاندان دابگرە', 'Fill in the filters and press Show') : ''}</span>}
            </div>
          )}
        </div>
        {showParams && def.filters.length > 0 && (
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
        <div className="rv-zslide">
          <button type="button" className="rv-ibtn sm" aria-label={t('بچووکتر', 'Zoom out')} onClick={() => step(-1)}><Icon name="zoomout" size={14} /></button>
          <input type="range" min={ZMIN} max={ZMAX} step={5} value={zoom} aria-label={t('گەورەکردن', 'Zoom')} onChange={(e) => zoomTo(Number(e.target.value))} />
          <button type="button" className="rv-ibtn sm" aria-label={t('گەورەتر', 'Zoom in')} onClick={() => step(1)}><Icon name="zoomin" size={14} /></button>
          <span className="ltr rv-zval">{zoom}%</span>
        </div>
      </div>
    </div>
  );
}
