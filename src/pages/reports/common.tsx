import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { api, type Page } from '../../lib/api';
import { useAuth } from '../../lib/auth';
import { saveBinary } from '../../lib/files';
import { useI18n } from '../../lib/i18n';
import { useLookups } from '../../lib/lookups';
import type { ProjectRow } from '../../lib/types';
import { Button, Checkbox, DateField, Segmented, SelectField } from '../../ui/controls';
import { LookupPicker } from '../../ui/LookupPicker';
import { useToast } from '../../ui/popups';
import { RecordSearch } from '../../ui/RecordSearch';
import { BureauSearch, EngineerSearch } from '../../ui/SearchBoxes';
import { useLedgerYears } from '../bureaus/status/data';
import { Code } from '../projects/common';
import { catalog, defaultValue, type Ctx, type FilterDef, type ReportDef, type ReportGroup, type Values } from './defs';
import type { ReportDoc } from './model';
import { excelOf, pdfOf, printPages, withAllPages } from './output';
import type { PageMeta, PageSetup } from './Pages';
import { REPORT_SETTINGS_DEFAULT, footerLines, useReportSettings } from '../../lib/reportSettings';

/** What the report definitions need from the app: wording, lookups and permissions. */
export function useReportCtx(): Ctx {
  const { lang, number } = useI18n();
  const lookups = useLookups();
  const { can } = useAuth();
  return useMemo<Ctx>(() => ({
    w: (ku, en) => (lang === 'ku' ? ku : en),
    label: lookups.label,
    list: lookups.list,
    number: (v) => number(v),
    can,
    ready: lookups.ready,
  }), [lang, lookups.ready, can]); // eslint-disable-line react-hooks/exhaustive-deps
}

/** The reports this person may see, by group. */
export function useCatalog(ctx: Ctx): ReportGroup[] {
  return useMemo(() => catalog(ctx)
    .map((g) => ({ ...g, reports: g.reports.filter((r) => (r.needs ?? []).every(ctx.can) && (!r.needsAny || r.needsAny.some(ctx.can))) }))
    .filter((g) => g.reports.length > 0), [ctx]);
}

export function findReport(groups: ReportGroup[], key: string): ReportDef | undefined {
  for (const g of groups) for (const r of g.reports) if (r.key === key) return r;
  return undefined;
}

export function useMeta(): PageMeta {
  const { user } = useAuth();
  const { lang } = useI18n();
  const w = useReportCtx().w;
  const settings = useReportSettings().data ?? REPORT_SETTINGS_DEFAULT;
  const [now] = useState(() => new Date());
  const pad = (n: number) => String(n).padStart(2, '0');
  return {
    date: `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())} ${pad(now.getHours())}:${pad(now.getMinutes())}`,
    preparedBy: user?.name ?? '',
    dateLabel: w('ڕێکەوت', 'Date'),
    preparedLabel: w('ئامادەکار', 'Prepared by'),
    pageWord: w('پەڕەی', 'Page'),
    ofWord: w('لە', 'of'),
    footer: footerLines(settings, lang),
    footerPage: settings.footer_page,
  };
}

export const missing = (def: ReportDef, v: Values) => (def.required ?? []).filter((k) => !v[k]);

/** Builds the report when `run` changes; keeps the last good one while a new one loads. */
export function useReportDoc(def: ReportDef | undefined, values: Values, run: number, ctx: Ctx) {
  const [doc, setDoc] = useState<ReportDoc | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const ticket = useRef(0);
  useEffect(() => {
    if (!def || run === 0 || !ctx.ready || missing(def, values).length) return;
    const mine = ++ticket.current;
    setLoading(true);
    setError('');
    def.build(values, ctx)
      .then((d) => { if (mine === ticket.current) setDoc(d); })
      .catch((e: unknown) => { if (mine === ticket.current) setError(e instanceof Error ? e.message : String(e)); })
      .finally(() => { if (mine === ticket.current) setLoading(false); });
  }, [run, def?.key, ctx.ready, ctx.w]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { setDoc(null); setError(''); }, [def?.key]);
  return { doc, loading, error };
}

/** Print, PDF and Excel for the report on screen. */
export function useReportOutput() {
  const toast = useToast();
  const { dir } = useI18n();
  const ctx = useReportCtx();
  const [busy, setBusy] = useState('');
  const run = useCallback(async (what: string, job: () => Promise<string | null | void>) => {
    setBusy(what);
    try {
      const saved = await job();
      if (typeof saved === 'string' && saved) toast(`${ctx.w('پاشەکەوت کرا', 'Saved')}: ${saved}`);
    } catch (e) {
      toast(`${ctx.w('هەڵەیەک ڕوویدا', 'Something went wrong')}: ${e instanceof Error ? e.message : String(e)}`, 'bad');
    } finally {
      setBusy('');
    }
  }, [toast, ctx]);
  return {
    busy,
    print: (pages: HTMLElement | null, setup: PageSetup) => pages && run(ctx.w('چاپکردن…', 'Printing…'), () => withAllPages(pages, () => printPages(pages, setup))),
    pdf: (pages: HTMLElement | null, doc: ReportDoc | null) => pages && doc && run(ctx.w('دروستکردنی PDF…', 'Making the PDF…'), async () =>
      saveBinary(`${doc.fileName}.pdf`, 'PDF', 'pdf', await withAllPages(pages, () => pdfOf(pages, (d, t) => setBusy(`PDF ${d} / ${t}`))))),
    excel: (doc: ReportDoc | null) => doc && run('Excel…', async () =>
      saveBinary(`${doc.fileName}.xlsx`, 'Excel', 'xlsx', excelOf(doc, dir === 'rtl', ctx.w('زانیاری', 'Details')))),
  };
}


/** One year, a range of years, or all years. */
function YearsFilter({ name, mode, values, label, w, onValues, line }: { line?: boolean; name: string; mode: string; values: Values; label: string; w: Ctx['w']; onValues: (v: Values) => void }) {
  // Up to next year, which can be paid in advance.
  const { this_year: now, oldest_year: oldest } = useLedgerYears(true);
  const years = Array.from({ length: now + 1 - oldest + 1 }, (_, i) => String(now + 1 - i)).map((y) => ({ value: y, label: y }));
  const pick = (k: string, lab: string) => <SelectField key={k} fieldClass="rp-year" label={lab} value={values[k]} onValue={(x) => onValues({ [k]: x })} options={years} />;
  const modes = [{ value: 'one', label: w('یەک ساڵ', 'One year') }, { value: 'range', label: w('لە ساڵ تا ساڵ', 'Range') }, { value: 'all', label: w('هەموو ساڵەکان', 'All years') }];
  return (
    <>
      {line ? <SelectField fieldClass="rp-period" label={label} value={mode} onValue={(x) => onValues({ [name]: x })} options={modes} />
        : <div className="field rp-period"><label>{label}</label><Segmented value={mode} label={label} onValue={(x) => onValues({ [name]: x })} options={modes} /></div>}
      {mode === 'one' && pick('year', w('ساڵ', 'Year'))}
      {mode === 'range' && <>{pick('from', w('لە ساڵی', 'From year'))}{pick('to', w('تا ساڵی', 'To year'))}</>}
    </>
  );
}

export const shownFilters = (def: ReportDef, values: Values) => def.filters.filter((f) => !f.when || f.when(values));

/** The least width a filter needs in the one-line header. Must match styles.css. */
function leastWidth(f: FilterDef, values: Values, text: (f: FilterDef) => string) {
  switch (f.kind) {
    case 'years': return 112 + (values[f.key] === 'one' ? 80 : values[f.key] === 'range' ? 168 : 0);
    case 'select': return 116;
    case 'date': return 128;
    case 'year': return 84;
    case 'check': return 30 + text(f).length * 7;
    case 'engineer': case 'bureau': case 'project': return 200;
    default: return 104;
  }
}

/** The report header: filters and the Show button, always on one line. Filters that do not fit move behind "More". */
export function FilterLine({ def, values, onValues, ctx, loading, disabled, onShow }: { def: ReportDef; values: Values; onValues: (v: Values) => void; ctx: Ctx; loading: ReactNode; disabled: boolean; onShow: () => void }) {
  const box = useRef<HTMLDivElement>(null); const more = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(0); const [open, setOpen] = useState(false);
  useLayoutEffect(() => {
    const el = box.current!; const read = () => setWidth(el.clientWidth);
    read(); const o = new ResizeObserver(read); o.observe(el);
    return () => o.disconnect();
  }, []);
  useEffect(() => setOpen(false), [def.key]);
  useEffect(() => {
    if (!open) return;
    const away = (e: MouseEvent) => { const t = e.target as HTMLElement; if (!more.current?.contains(t) && !t.closest('.dropdown')) setOpen(false); };
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(false); };
    addEventListener('mousedown', away); addEventListener('keydown', esc);
    return () => { removeEventListener('mousedown', away); removeEventListener('keydown', esc); };
  }, [open]);

  const all = shownFilters(def, values);
  const GAP = 8; const least = all.map((f) => leastWidth(f, values, (x) => ctx.w(x.label.ku, x.label.en)) + GAP);
  const room = width - 24 - 108; // the padding and the Show button
  const count = (space: number) => { let used = 0; let n = 0; while (n < all.length && used + least[n] <= space) used += least[n++]; return n; };
  const n = !width || count(room) === all.length ? all.length : Math.max(1, count(room - 96));
  const rest = all.slice(n); const set = rest.filter((f) => (values[f.key] ?? '') !== defaultValue(f)).length;
  return (
    <div ref={box} className="toolbar rp-filters" onKeyDown={(e) => { if (e.key === 'Enter' && (e.target as HTMLElement).tagName !== 'BUTTON') onShow(); }}>
      <ReportFilters def={def} values={values} onValues={onValues} ctx={ctx} only={all.slice(0, n)} line />
      {rest.length > 0 && (
        <div className="rp-more" ref={more}>
          <Button icon="filter" aria-expanded={open} onClick={() => setOpen(!open)}>{ctx.w('زیاتر', 'More')}{set > 0 && <span className="badge">{set}</span>}</Button>
          {open && <div className="rp-more-panel" role="dialog" aria-label={ctx.w('فلتەری زیاتر', 'More filters')}><ReportFilters def={def} values={values} onValues={onValues} ctx={ctx} only={rest} /></div>}
        </div>
      )}
      <span className="grow" />
      {loading}
      <Button variant="primary" icon="eye" disabled={disabled} onClick={onShow}>{ctx.w('پیشاندان', 'Show')}</Button>
    </div>
  );
}

/** Portrait or landscape as the person last chose it for each report. Without a choice a report opens its own way. */
const PAGE_KEY = 'keu.report.page';
const pageChoices = (): Record<string, PageSetup['orientation']> => { try { return JSON.parse(localStorage.getItem(PAGE_KEY) ?? '{}'); } catch { return {}; } };
export const orientationOf = (key: string, doc: ReportDoc): PageSetup['orientation'] => pageChoices()[key] ?? doc.orientation ?? 'portrait';
export const keepOrientation = (key: string, o: PageSetup['orientation']) => localStorage.setItem(PAGE_KEY, JSON.stringify({ ...pageChoices(), [key]: o }));

/** A report's filters as form fields. Picked people and bureaus keep their name in `${key}__label`. */
export function ReportFilters({ def, values, onValues, ctx, only, line }: { /** Only these filters. */ only?: FilterDef[]; /** In the one-line header. */ line?: boolean; def: ReportDef; values: Values; onValues: (v: Values) => void; ctx: Ctx }) {
  const set = (k: string, v: string, extra: Values = {}) => onValues({ ...values, [k]: v, ...extra });
  const L = (x: { ku: string; en: string }) => ctx.w(x.ku, x.en);
  const year = new Date().getFullYear();
  return (
    <>
      {(only ?? shownFilters(def, values)).map((f) => {
        const label = L(f.label);
        const v = values[f.key] ?? '';
        switch (f.kind) {
          case 'years': return <YearsFilter key={f.key} mode={v} values={values} label={label} w={ctx.w} onValues={(x) => onValues({ ...values, ...x })} name={f.key} line={line} />;
          case 'select': return <SelectField key={f.key} fieldClass={f.wide ? 'rp-wide' : undefined} label={label} value={v} onValue={(x) => set(f.key, x)} options={f.options.map((o) => ({ value: o.value, label: L(o.label) }))} />;
          case 'lookup': return <LookupPicker key={f.key} label={label} type={f.type} value={v} onValue={(x) => set(f.key, x)} emptyLabel={ctx.w('هەموو', 'All')} />;
          case 'year': return <SelectField key={f.key} label={label} value={v} onValue={(x) => set(f.key, x)} options={Array.from({ length: year + 2 - 2000 }, (_, i) => String(year + 1 - i)).map((y) => ({ value: y, label: y }))} />;
          case 'date': return <DateField key={f.key} label={label} value={v} onValue={(x) => set(f.key, x)} />;
          case 'check': return <Checkbox key={f.key} label={label} checked={v === '1'} onValue={(x) => set(f.key, x ? '1' : '')} />;
          case 'engineer': return <div key={f.key} className="rp-pick"><EngineerSearch label={label} value={v ? Number(v) : null} shown={v ? { keu_id: Number(values[`${f.key}__no`] ?? 0), full_name: values[`${f.key}__label`] ?? '' } : null}
            onValue={(id, e) => set(f.key, id ? String(id) : '', { [`${f.key}__label`]: e?.full_name ?? '', [`${f.key}__no`]: e ? String(e.keu_id) : '' })} /></div>;
          case 'bureau': return <div key={f.key} className="rp-pick"><BureauSearch label={label} value={v ? Number(v) : null} shown={v ? { id: Number(v), keu_id: Number(values[`${f.key}__no`] ?? 0), name: values[`${f.key}__label`] ?? '' } : null}
            onValue={(id, b) => set(f.key, id ? String(id) : '', { [`${f.key}__label`]: b?.name ?? '', [`${f.key}__no`]: b ? String(b.keu_id) : '' })} /></div>;
          case 'project': return <div key={f.key} className="rp-pick"><RecordSearch<ProjectRow> label={label} value={v ? Number(v) : null} icon="project" queryKey="projects"
            placeholder={ctx.w('کۆد یان ناوی پرۆژە بنووسە', 'Type a project code or name')} typeHint={ctx.w('کۆد، ناو، خاوەن یان نووسینگە', 'Code, name, owner or bureau')}
            shown={v ? <span>{values[`${f.key}__label`]}</span> : null}
            onPick={(p) => set(f.key, p ? String(p.id) : '', { [`${f.key}__label`]: p ? `${p.code} · ${p.name}` : '' })}
            search={(q) => api.get<Page<ProjectRow>>('/projects', { q, per_page: 20 }).then((r) => r.data)}
            item={(p) => <><Code c={p.code} /><span className="grow">{p.name}</span><span className="muted small">{p.owner_name}</span></>} /></div>;
        }
      })}
    </>
  );
}
