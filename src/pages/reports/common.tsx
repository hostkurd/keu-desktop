import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { api, type Page } from '../../lib/api';
import { useAuth } from '../../lib/auth';
import { saveBinary } from '../../lib/files';
import { useI18n } from '../../lib/i18n';
import { useLookups } from '../../lib/lookups';
import { Checkbox, DateField, SelectField } from '../../ui/controls';
import { LookupPicker } from '../../ui/LookupPicker';
import { useToast } from '../../ui/popups';
import { RecordSearch } from '../../ui/RecordSearch';
import { BureauSearch, EngineerSearch } from '../../ui/SearchBoxes';
import { catalog, type Ctx, type ReportDef, type ReportGroup, type Values } from './defs';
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
    footerTitle: settings.footer_title,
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

type ProjectHit = { id: number; name: string; bureau: { keu_id: number; name: string } | null; start_date: string | null };

/** A report's filters as form fields. Picked people and bureaus keep their name in `${key}__label`. */
export function ReportFilters({ def, values, onValues, ctx }: { def: ReportDef; values: Values; onValues: (v: Values) => void; ctx: Ctx }) {
  const set = (k: string, v: string, extra: Values = {}) => onValues({ ...values, [k]: v, ...extra });
  const L = (x: { ku: string; en: string }) => ctx.w(x.ku, x.en);
  const year = new Date().getFullYear();
  return (
    <>
      {def.filters.map((f) => {
        const label = L(f.label);
        const v = values[f.key] ?? '';
        switch (f.kind) {
          case 'select': return <SelectField key={f.key} label={label} value={v} onValue={(x) => set(f.key, x)} options={f.options.map((o) => ({ value: o.value, label: L(o.label) }))} />;
          case 'lookup': return <LookupPicker key={f.key} label={label} type={f.type} value={v} onValue={(x) => set(f.key, x)} emptyLabel={ctx.w('هەموو', 'All')} />;
          case 'year': return <SelectField key={f.key} label={label} value={v} onValue={(x) => set(f.key, x)} options={Array.from({ length: year + 2 - 2000 }, (_, i) => String(year + 1 - i)).map((y) => ({ value: y, label: y }))} />;
          case 'date': return <DateField key={f.key} label={label} value={v} onValue={(x) => set(f.key, x)} />;
          case 'check': return <Checkbox key={f.key} label={label} checked={v === '1'} onValue={(x) => set(f.key, x ? '1' : '')} />;
          case 'engineer': return <div key={f.key} className="rp-pick"><EngineerSearch label={label} value={v ? Number(v) : null} shown={v ? { keu_id: Number(values[`${f.key}__no`] ?? 0), full_name: values[`${f.key}__label`] ?? '' } : null}
            onValue={(id, e) => set(f.key, id ? String(id) : '', { [`${f.key}__label`]: e?.full_name ?? '', [`${f.key}__no`]: e ? String(e.keu_id) : '' })} /></div>;
          case 'bureau': return <div key={f.key} className="rp-pick"><BureauSearch label={label} value={v ? Number(v) : null} shown={v ? { id: Number(v), keu_id: Number(values[`${f.key}__no`] ?? 0), name: values[`${f.key}__label`] ?? '' } : null}
            onValue={(id, b) => set(f.key, id ? String(id) : '', { [`${f.key}__label`]: b?.name ?? '', [`${f.key}__no`]: b ? String(b.keu_id) : '' })} /></div>;
          case 'project': return <div key={f.key} className="rp-pick"><RecordSearch<ProjectHit> label={label} value={v ? Number(v) : null} icon="project" queryKey="projects"
            placeholder={ctx.w('ناوی پڕۆژە بنووسە', 'Type a project name')} typeHint={ctx.w('ناوی پڕۆژە یان نووسینگە', 'Project or bureau name')}
            shown={v ? <span>{values[`${f.key}__label`]}</span> : null}
            onPick={(p) => set(f.key, p ? String(p.id) : '', { [`${f.key}__label`]: p?.name ?? '' })}
            search={(q) => api.get<Page<ProjectHit>>('/projects', { q, per_page: 20 }).then((r) => r.data)}
            item={(p) => <><span className="grow">{p.name}</span><span className="muted small">{p.bureau ? `${p.bureau.keu_id} · ${p.bureau.name}` : ''}</span><span className="muted small ltr">{p.start_date}</span></>} /></div>;
        }
      })}
    </>
  );
}
