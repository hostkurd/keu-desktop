import { useEffect, useMemo, useRef, useState } from 'react';
import { useI18n } from '../../lib/i18n';
import { keys, useDocument, useShortcut } from '../../shell/docs';
import { Ribbon, RibbonButton, RibbonColumn, RibbonGroup, RibbonSmall } from '../../shell/ribbon';
import { StatusText } from '../../shell/StatusText';
import { Button, SearchBox, Spinner } from '../../ui/controls';
import { Icon } from '../../ui/Icon';
import { Pane } from '../../ui/layout';
import { defaults, type Values } from './defs';
import { findReport, missing, ReportFilters, useCatalog, useMeta, useReportCtx, useReportDoc, useReportOutput } from './common';
import { ReportPages, type PageSetup } from './Pages';
import { useReportViewer } from './ReportViewer';

/** The Reports section: the list of reports, the chosen report's filters and its pages. */
export function ReportsPage() {
  const ctx = useReportCtx();
  const { number } = useI18n();
  const groups = useCatalog(ctx);
  const meta = useMeta();
  const out = useReportOutput();
  const openViewer = useReportViewer();
  const L = (x: { ku: string; en: string }) => ctx.w(x.ku, x.en);
  useDocument(ctx.w('ڕاپۆرتەکان', 'Reports'), 'chart');

  const [key, setKey] = useState(() => localStorage.getItem('keu.report') ?? 'engineers-by-group');
  const def = findReport(groups, key) ?? groups[0]?.reports[0];
  const [values, setValues] = useState<Values>(() => (def ? defaults(def) : {}));
  const [run, setRun] = useState(0);
  const { doc, loading, error } = useReportDoc(def, values, run, ctx);
  const [q, setQ] = useState('');
  const [zoom, setZoom] = useState(100);
  const [setup, setSetup] = useState<PageSetup>({ orientation: 'portrait', margins: 'normal' });
  const [pages, setPages] = useState(0);
  const pagesRef = useRef<HTMLDivElement>(null);

  const pick = (k: string) => {
    const d = findReport(groups, k);
    if (!d) return;
    setKey(k);
    localStorage.setItem('keu.report', k);
    setValues(defaults(d));
    setRun(missing(d, defaults(d)).length ? 0 : (r) => r + 1);
  };
  // Show the first report straight away when nothing must be chosen first.
  useEffect(() => { if (def && run === 0 && !missing(def, values).length) setRun(1); }, [def?.key]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (doc) setSetup((s) => ({ ...s, orientation: doc.orientation ?? 'portrait' })); }, [doc]);

  const canShow = !!def && missing(def, values).length === 0 && !loading;
  const show = () => canShow && setRun((r) => r + 1);
  useShortcut(keys.plain('F5'), show);
  useShortcut(keys.ctrl('p'), () => doc && void out.print(pagesRef.current, setup));

  const k = q.trim().toLowerCase();
  const shown = useMemo(() => groups.map((g) => ({ ...g, reports: g.reports.filter((r) => !k || L(r.name).toLowerCase().includes(k) || L(r.hint).toLowerCase().includes(k)) })).filter((g) => g.reports.length), [groups, k]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!def) return <div className="empty grow">{ctx.w('هیچ ڕاپۆرتێک بۆ تۆ نییە', 'No reports for you')}</div>;
  const noDoc = !doc || loading;

  return (
    <>
      <Ribbon>
        <RibbonGroup label={ctx.w('ڕاپۆرت', 'Report')}>
          <RibbonButton icon="eye" tone="blue" label={ctx.w('پیشاندان', 'Show')} onClick={show} disabled={!canShow} shortcut="F5" />
          <RibbonButton icon="print" label={ctx.w('چاپکردن', 'Print')} onClick={() => void out.print(pagesRef.current, setup)} disabled={noDoc} shortcut="Ctrl+P" />
          <RibbonColumn>
            <RibbonSmall icon="pdf" tone="red" label="PDF" onClick={() => void out.pdf(pagesRef.current, doc)} disabled={noDoc} />
            <RibbonSmall icon="excel" tone="green" label="Excel" onClick={() => void out.excel(doc)} disabled={noDoc} />
          </RibbonColumn>
          <RibbonButton icon="viewer" label={ctx.w('کردنەوە لە بینەری ڕاپۆرت', 'Open in report viewer')} onClick={() => openViewer(def.key, values)} />
        </RibbonGroup>
        <RibbonGroup label={ctx.w('پەڕە', 'Page')}>
          <RibbonColumn>
            <RibbonSmall icon="portrait" label={ctx.w('ستوونی', 'Portrait')} pressed={setup.orientation === 'portrait'} onClick={() => setSetup({ ...setup, orientation: 'portrait' })} />
            <RibbonSmall icon="landscape" label={ctx.w('ئاسۆیی', 'Landscape')} pressed={setup.orientation === 'landscape'} onClick={() => setSetup({ ...setup, orientation: 'landscape' })} />
          </RibbonColumn>
          <RibbonColumn>
            <RibbonSmall icon="zoomin" label={ctx.w('گەورەتر', 'Zoom in')} onClick={() => setZoom(Math.min(200, zoom + 10))} />
            <RibbonSmall icon="zoomout" label={ctx.w('بچووکتر', 'Zoom out')} onClick={() => setZoom(Math.max(40, zoom - 10))} />
          </RibbonColumn>
          <RibbonColumn>
            <RibbonSmall icon="margins" label={ctx.w('پەراوێزی تەسک', 'Narrow margins')} pressed={setup.margins === 'narrow'} onClick={() => setSetup({ ...setup, margins: setup.margins === 'narrow' ? 'normal' : 'narrow' })} />
            <RibbonSmall icon="actual" label="100%" onClick={() => setZoom(100)} />
          </RibbonColumn>
        </RibbonGroup>
      </Ribbon>
      <StatusText>{ctx.w('ڕاپۆرت', 'Report')}: {L(def.name)}{pages ? ` · ${number(pages)} ${ctx.w('پەڕە', 'pages')}` : ''}{out.busy ? ` · ${out.busy}` : ''}</StatusText>

      <Pane width={266}>
        <div style={{ padding: '10px 10px 4px' }}><SearchBox value={q} onValue={setQ} placeholder={ctx.w('گەڕانی ڕاپۆرت', 'Find a report')} width="100%" /></div>
        {shown.map((g) => (
          <div key={g.key} className="rp-cat">
            <div className="pane-title"><Icon name={g.icon} size={14} /><span className="grow">{L(g.name)}</span></div>
            {g.reports.map((r) => (
              <button key={r.key} type="button" className={`nav ${r.key === def.key ? 'on' : ''}`} title={L(r.hint)} onClick={() => pick(r.key)} onDoubleClick={() => openViewer(r.key)}>
                <span className="grow">{L(r.name)}</span>
              </button>
            ))}
          </div>
        ))}
      </Pane>

      <div className="col grow" style={{ minWidth: 0 }}>
        <div className="toolbar rp-filters" onKeyDown={(e) => { if (e.key === 'Enter' && (e.target as HTMLElement).tagName !== 'BUTTON') show(); }}>
          <ReportFilters def={def} values={values} onValues={setValues} ctx={ctx} />
          <span className="grow" />
          {loading && <Spinner size={16} />}
          <Button variant="primary" icon="eye" disabled={!canShow} onClick={show}>{ctx.w('پیشاندان', 'Show')}</Button>
        </div>
        <div className="rp-stage">
          {doc && <ReportPages ref={pagesRef} doc={doc} setup={setup} meta={meta} zoom={zoom} onPages={setPages} />}
          {!doc && (
            <div className="rv-state">
              {loading ? <Spinner size={28} /> : error ? <span className="c-red">{error}</span>
                : <span className="muted">{missing(def, values).length ? ctx.w('فلتەرەکان پڕ بکەرەوە و پیشاندان دابگرە', 'Fill in the filters and press Show') : ''}</span>}
            </div>
          )}
          {doc && error && <div className="rp-error c-red">{error}</div>}
        </div>
      </div>
    </>
  );
}
