import { api, type Page, type Single } from '../../lib/api';
import { TAX_KINDS, type TaxKind } from '../../lib/areaTax';
import type { LookupEntry, LookupType, Project, ProjectQr, ProjectRow } from '../../lib/types';
import { fetchDoc } from '../documents/docs';
import type { Block, Cell, Column, ReportDoc, Tone } from './model';
import { cash, feeOf, fetchAccount, fetchLedger, owes, spanOf, unpriced, type LedgerYear, type Period, type YearState } from '../bureaus/status/data';

/** A Kurdish and an English wording. */
export type L = { ku: string; en: string };
export const l = (ku: string, en: string): L => ({ ku, en });

export type FilterDef = { key: string; label: L; /** Shown only when this is true. */ when?: (v: Values) => boolean; wide?: boolean } & (
  | { kind: 'select'; options: { value: string; label: L }[]; def: string }
  | { kind: 'lookup'; type: LookupType }
  | { kind: 'year' }
  /** One year, a range or all years: sets `${key}` (one, range, all), year, from and to. */
  | { kind: 'years' }
  | { kind: 'date'; def: 'today' | 'monthStart' | 'yearStart' }
  | { kind: 'check'; def: boolean }
  | { kind: 'engineer' | 'bureau' | 'project' }
);
export type Values = Record<string, string>;

export type Ctx = {
  w: (ku: string, en: string) => string;
  /** A lookup entry's name in the current language. */
  label: (type: LookupType, id: number | null | undefined) => string;
  list: (type: LookupType) => LookupEntry[];
  number: (v: number) => string;
  can: (permission: string) => boolean;
  /** Lookups are loaded (names can be shown). */
  ready: boolean;
};

export type ReportDef = {
  key: string;
  name: L;
  /** Shown in the catalog under the report name. */
  hint: L;
  filters: FilterDef[];
  /** Also needs these permissions (all of them), besides reports.view. */
  needs?: string[];
  /** Needs at least one of these. */
  needsAny?: string[];
  /** The filters that must be filled before the report can be shown. */
  required?: string[];
  build: (v: Values, c: Ctx) => Promise<ReportDoc>;
};
export type ReportGroup = { key: string; name: L; icon: 'users' | 'building' | 'project' | 'money'; reports: ReportDef[] };

/* ---- helpers ---------------------------------------------------------------- */

const ymd = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
export function defaultValue(f: FilterDef): string {
  const now = new Date();
  switch (f.kind) {
    case 'select': return f.def;
    case 'check': return f.def ? '1' : '';
    case 'year': return String(now.getFullYear());
    case 'years': return 'one';
    case 'date': return f.def === 'today' ? ymd(now) : f.def === 'monthStart' ? ymd(new Date(now.getFullYear(), now.getMonth(), 1)) : `${now.getFullYear()}-01-01`;
    default: return '';
  }
}
export const defaults = (def: ReportDef, given: Values = {}): Values =>
{
  const now = new Date().getFullYear();
  const years: Values = def.filters.some((f) => f.kind === 'years') ? { year: given.year ?? String(now), from: given.from ?? String(now - 3), to: given.to ?? String(now) } : {};
  return { ...years, ...Object.fromEntries(def.filters.map((f) => [f.key, given[f.key] ?? defaultValue(f)])) };
};

const ltr = (v: string | number | null | undefined): Cell => ({ v: v ?? '', ltr: true });
const num = (v: unknown) => (v === null || v === undefined || v === '' ? 0 : Number(v));
const money = (c: Ctx, v: unknown, cur: string | null | undefined) => `${c.number(num(v))} ${cur ?? ''}`.trim();
const pct = (part: number, total: number) => (total ? ((part / total) * 100).toFixed(1) : '0.0');
const today = () => ymd(new Date());
const yes = (v: string | undefined) => v === '1';
const filterParams = (pairs: [string, string | undefined][]) =>
  Object.fromEntries(pairs.filter(([, v]) => v !== undefined && v !== '').map(([k, v]) => [`filter[${k}]`, v!]));
const gender = (c: Ctx, g: number | null | undefined) => (g === 1 ? c.w('نێر', 'Male') : g === 2 ? c.w('مێ', 'Female') : '');
const all = (c: Ctx) => c.w('هەموو', 'All');
/** "Branch: Sulaymaniyah · Rank: …" for the filters that are set. */
const chosen = (_c: Ctx, parts: [string, string][]) => parts.filter(([, v]) => v).map(([k, v]) => `${k}: ${v}`).join(' · ');
const sum = (xs: number[]) => xs.reduce((a, b) => a + b, 0);

/** Totals per currency, never added across currencies. */
function byCurrency<T>(rows: T[], cur: (r: T) => string, amount: (r: T) => number) {
  const out = new Map<string, { count: number; total: number }>();
  for (const r of rows) {
    const k = cur(r) || 'IQD';
    const e = out.get(k) ?? { count: 0, total: 0 };
    e.count++;
    e.total += amount(r);
    out.set(k, e);
  }
  return [...out.entries()].sort(([a], [b]) => a.localeCompare(b));
}

type Payment = {
  id: number; receipt_no: string | null; type_id: number; for_year: number | null; installment_no: number | null; amount: string; currency: string;
  paid_on: string; voided: boolean; void_reason: string | null; voided_at: string | null; voided_by_name: string | null; created_by_name: string | null;
  payer: 'engineer' | 'bureau'; payer_no: number | null; payer_name: string | null; project_code: string | null; project_name: string | null; years: number[] | null; note: string | null;
};
type Bureau = {
  id: number; keu_id: number; name: string; owner_name: string | null; owner: { keu_id: number; full_name: string } | null;
  type_id: number | null; status_id: number | null; branch_id: number | null; phone: string | null; fields: number[]; fields_without_head: number[]; needs_head?: boolean;
};
type EngineerRow = {
  id: number; keu_id: number; full_name: string; gender: number | null; phone: string | null; branch_id: number | null; field_id: number | null;
  rank_id: number | null; university_id: number | null; work_type_id: number | null; graduation_year: number | null; join_date_suly: string | null; deceased: boolean;
};
/** What the renewals report can show. */
const RENEWALS: Record<string, L> = {
  owing: l('قەرزار', 'Payment not done'), unpaid: l('ساڵانەیان نوێ نەکردۆتەوە', 'Not renewed'), partly_paid: l('بەشێکی پارەدانی ماوە', 'Partly paid'),
  paid: l('ساڵانەیان نوێ کردۆتەوە', 'Renewed'), hold: l('هەڵپەسێردراو (لێخۆشبوو)', 'On hold (no fee)'), all: l('هەموو', 'All'),
};
const isTotals = (v: Values) => v.period !== 'one' && v.layout === 'totals';
const BIG = { per_page: 5000 };
const TAX_NAMES: Record<TaxKind, L> = { design: l('باجی دیزاین', 'Design tax'), checking: l('باجی چێککردنی دیزاین', 'Design checking tax'), supervision: l('باجی سەرپەرشتی', 'Supervision tax') };
const WORK_NAMES: Record<TaxKind, L> = { design: l('دیزاین', 'Design'), checking: l('چێککردنی دیزاین', 'Design checking'), supervision: l('سەرپەرشتی', 'Supervision') };
const workName = (c: Ctx, kind: TaxKind) => c.w(WORK_NAMES[kind].ku, WORK_NAMES[kind].en);
/** A projects list as its works, one per tax: each tax has its own bureau and payments. */
const worksOf = (rows: ProjectRow[]) => rows.flatMap((project) => project.works.map((work) => ({ project, ...work })));
const bureauText = (b: { keu_id: number; name: string }) => `${b.keu_id} · ${b.name}`;
const taxName = (c: Ctx, kind: TaxKind) => c.w(TAX_NAMES[kind].ku, TAX_NAMES[kind].en);
const paymentsQuery = (from: string, to: string, payer: string, extra: [string, string | undefined][] = []) => ({
  ...BIG, sort: 'paid_on', ...filterParams([['paid_on][gte', from], ['paid_on][lte', to], ...extra]), ...(payer && payer !== 'all' ? { payer } : {}),
});
const payerFilter = (c: Ctx): FilterDef => ({
  key: 'payer', label: l('پارەدەر', 'Payer'), kind: 'select', def: c.can('payments.engineers.view') && c.can('payments.bureaus.view') ? 'all' : c.can('payments.bureaus.view') ? 'bureau' : 'engineer',
  options: [{ value: 'all', label: l('هەموو', 'All') }, { value: 'engineer', label: l('ئەندازیاران', 'Engineers') }, { value: 'bureau', label: l('نووسینگەکان', 'Bureaus') }],
});
const payerName = (c: Ctx, v: string) => (v === 'engineer' ? c.w('ئەندازیاران', 'Engineers') : v === 'bureau' ? c.w('نووسینگەکان', 'Bureaus') : c.w('هەموو پارەدەران', 'All payers'));
const typeName = (c: Ctx, p: Payment) => c.label('payment-types', p.type_id);
const forWhat = (p: Payment) => p.project_name ?? (p.years && p.years.length > 1 ? p.years.join(', ') : p.for_year ? String(p.for_year) : '');

/* ---- engineer groups -------------------------------------------------------- */

const ENGINEER_GROUPS: { value: string; label: L; lookup?: LookupType }[] = [
  { value: 'branch', label: l('لق', 'Branch'), lookup: 'branches' },
  { value: 'field', label: l('پسپۆڕی', 'Field'), lookup: 'fields' },
  { value: 'rank', label: l('پلە', 'Rank'), lookup: 'engineer-ranks' },
  { value: 'city', label: l('شار', 'City'), lookup: 'cities' },
  { value: 'university', label: l('زانکۆ', 'University'), lookup: 'universities' },
  { value: 'work_type', label: l('جۆری کار', 'Work type'), lookup: 'work-types' },
  { value: 'nationality', label: l('نەتەوە', 'Nationality'), lookup: 'nationalities' },
  { value: 'gender', label: l('ڕەگەز', 'Gender') },
  { value: 'graduation_year', label: l('ساڵی دەرچوون', 'Graduation year') },
  { value: 'join_year', label: l('ساڵی ئەندامبوون', 'Join year') },
];
const BUREAU_GROUPS: { value: string; label: L; lookup: LookupType }[] = [
  { value: 'status', label: l('دۆخ', 'Status'), lookup: 'bureau-statuses' },
  { value: 'type', label: l('جۆر', 'Type'), lookup: 'bureau-types' },
  { value: 'branch', label: l('لق', 'Branch'), lookup: 'branches' },
  { value: 'field', label: l('بوار', 'Field'), lookup: 'fields' },
];

/* ---- the catalog -------------------------------------------------------------- */

export function catalog(c: Ctx): ReportGroup[] {
  const notSet = c.w('دیاری نەکراوە', 'Not set');
  const sign = (labels: L[]): Block => ({ kind: 'sign', labels: labels.map((x) => c.w(x.ku, x.en)) });

  return [
    {
      key: 'engineers', name: l('ئەندازیاران', 'Engineers'), icon: 'users', reports: [
        {
          key: 'engineers-by-group', name: l('ژمارەی ئەندازیاران بە پێی گرووپ', 'Engineers by group'), hint: l('لق، پسپۆڕی، پلە، زانکۆ...', 'Branch, field, rank, university…'),
          needs: ['engineers.view'],
          filters: [
            { key: 'group', label: l('گرووپ بە پێی', 'Group by'), kind: 'select', def: 'branch', options: ENGINEER_GROUPS.map((g) => ({ value: g.value, label: g.label })) },
            { key: 'alive', label: l('دۆخ', 'Status'), kind: 'select', def: 'alive', options: [{ value: 'alive', label: l('تەنها زیندووەکان', 'Living only') }, { value: 'all', label: l('هەموو', 'All') }] },
            { key: 'branch', label: l('لق', 'Branch'), kind: 'lookup', type: 'branches' },
            { key: 'split', label: l('بە پێی ڕەگەز جیا بکەرەوە', 'Split by gender'), kind: 'check', def: true },
          ],
          async build(v) {
            const g = ENGINEER_GROUPS.find((x) => x.value === v.group) ?? ENGINEER_GROUPS[0];
            const split = yes(v.split) && g.value !== 'gender';
            const r = await api.get<Single<{ total: number; rows: Record<string, number | null>[] }>>('/reports/engineers', {
              group: g.value, ...(v.alive === 'alive' ? { deceased: 0 } : {}), ...(v.branch ? { branch_id: v.branch } : {}), ...(split ? { split: 'gender' } : {}),
            });
            const rows = r.data.rows;
            const name = (row: Record<string, number | null>) => {
              const id = row[g.value];
              if (id === null || id === undefined) return notSet;
              if (g.value === 'gender') return gender(c, id) || notSet;
              return g.lookup ? c.label(g.lookup, id) : String(id);
            };
            const total = r.data.total;
            const groupLabel = c.w(g.label.ku, g.label.en);
            return {
              title: `${c.w('ژمارەی ئەندازیاران بە پێی', 'Engineers by')} ${groupLabel}`,
              subtitle: chosen(c, [[c.w('دۆخ', 'Status'), v.alive === 'alive' ? c.w('تەنها زیندووەکان', 'Living only') : all(c)], [c.w('لق', 'Branch'), v.branch ? c.label('branches', Number(v.branch)) : '']]),
              fileName: `engineers-by-${g.value}`,
              blocks: [{
                kind: 'table',
                columns: [{ label: '#', kind: 'num', width: '6%' }, { label: groupLabel }, ...(split ? [{ label: c.w('نێر', 'Male'), kind: 'num' as const }, { label: c.w('مێ', 'Female'), kind: 'num' as const }] : []), { label: c.w('کۆ', 'Total'), kind: 'num', bold: true }, { label: '%', kind: 'num' }],
                rows: rows.map((row, i) => [i + 1, name(row), ...(split ? [c.number(row.male ?? 0), c.number(row.female ?? 0)] : []), c.number(row.count ?? 0), pct(row.count ?? 0, total)]),
                foot: ['', c.w('کۆی گشتی', 'Total'), ...(split ? [c.number(sum(rows.map((x) => x.male ?? 0))), c.number(sum(rows.map((x) => x.female ?? 0)))] : []), c.number(total), '100'],
              }],
            };
          },
        },
        {
          key: 'engineer-list', name: l('لیستی ئەندازیاران', 'Engineer list'), hint: l('بە پێی لق، پسپۆڕی و پلە', 'By branch, field and rank'), needs: ['engineers.view'],
          filters: [
            { key: 'branch', label: l('لق', 'Branch'), kind: 'lookup', type: 'branches' },
            { key: 'field', label: l('پسپۆڕی', 'Field'), kind: 'lookup', type: 'fields' },
            { key: 'rank', label: l('پلە', 'Rank'), kind: 'lookup', type: 'engineer-ranks' },
            { key: 'status', label: l('دۆخ', 'Status'), kind: 'select', def: 'alive', options: [{ value: 'alive', label: l('تەنها زیندووەکان', 'Living only') }, { value: 'deceased', label: l('کۆچی دوایی کردووە', 'Deceased') }, { value: 'all', label: l('هەموو', 'All') }] },
            { key: 'sort', label: l('ڕیزکردن', 'Sort by'), kind: 'select', def: 'keu_id', options: [{ value: 'keu_id', label: l('ژمارەی ئەندامێتی', 'KEU no.') }, { value: 'full_name', label: l('ناو', 'Name') }] },
          ],
          async build(v) {
            const r = await api.get<Single<EngineerRow[]>>('/engineers/export', {
              fields: 'id,keu_id,full_name,gender,phone,branch_id,field_id,rank_id', sort: v.sort || 'keu_id', ...filterParams([['branch_id', v.branch], ['field_id', v.field], ['rank_id', v.rank]]),
              ...(v.status === 'alive' ? { deceased: 0 } : v.status === 'deceased' ? { deceased: 1 } : {}),
            });
            const rows = r.data;
            return {
              title: c.w('لیستی ئەندازیاران', 'Engineer list'),
              subtitle: [chosen(c, [[c.w('لق', 'Branch'), v.branch ? c.label('branches', Number(v.branch)) : ''], [c.w('پسپۆڕی', 'Field'), v.field ? c.label('fields', Number(v.field)) : ''], [c.w('پلە', 'Rank'), v.rank ? c.label('engineer-ranks', Number(v.rank)) : '']]), `${c.number(rows.length)} ${c.w('ئەندازیار', 'engineers')}`].filter(Boolean).join(' · '),
              fileName: 'engineer-list',
              blocks: [{
                kind: 'table',
                columns: [{ label: '#', kind: 'num', width: '6%' }, { label: c.w('ژمارە', 'KEU no.'), kind: 'ltr', width: '9%' }, { label: c.w('ناو', 'Name'), bold: true }, { label: c.w('ڕەگەز', 'Gender') }, { label: c.w('لق', 'Branch') }, { label: c.w('پسپۆڕی', 'Field') }, { label: c.w('پلە', 'Rank') }, { label: c.w('تەلەفۆن', 'Phone'), kind: 'ltr' }],
                rows: rows.map((e, i) => [i + 1, e.keu_id, e.full_name, gender(c, e.gender), c.label('branches', e.branch_id), c.label('fields', e.field_id), c.label('engineer-ranks', e.rank_id), e.phone]),
                empty: c.w('هیچ ئەندازیارێک نییە', 'No engineers'),
              }],
            };
          },
        },
        {
          key: 'new-members', name: l('ئەندامانی نوێ لە ماوەیەکدا', 'New members in a period'), hint: l('بە پێی بەرواری ئەندامبوون', 'By date joined'), needs: ['engineers.view'],
          filters: [
            { key: 'from', label: l('لە', 'From'), kind: 'date', def: 'yearStart' },
            { key: 'to', label: l('بۆ', 'To'), kind: 'date', def: 'today' },
            { key: 'branch', label: l('لق', 'Branch'), kind: 'lookup', type: 'branches' },
          ],
          required: ['from', 'to'],
          async build(v) {
            const r = await api.get<Single<EngineerRow[]>>('/engineers/export', {
              fields: 'id,keu_id,full_name,gender,branch_id,field_id,university_id,graduation_year,join_date_suly', sort: 'join_date_suly', ...filterParams([['join_date_suly][gte', v.from], ['join_date_suly][lte', v.to], ['branch_id', v.branch]]),
            });
            const rows = r.data;
            return {
              title: c.w('ئەندامانی نوێ', 'New members'),
              subtitle: [`${v.from} → ${v.to}`, v.branch ? `${c.w('لق', 'Branch')}: ${c.label('branches', Number(v.branch))}` : ''].filter(Boolean).join(' · '),
              fileName: `new-members-${v.from}_${v.to}`,
              blocks: [
                { kind: 'cards', items: [{ label: c.w('ئەندامی نوێ', 'New members'), value: c.number(rows.length) }, { label: c.w('نێر', 'Male'), value: c.number(rows.filter((e) => e.gender === 1).length) }, { label: c.w('مێ', 'Female'), value: c.number(rows.filter((e) => e.gender === 2).length) }] },
                {
                  kind: 'table',
                  columns: [{ label: '#', kind: 'num', width: '6%' }, { label: c.w('ژمارە', 'KEU no.'), kind: 'ltr', width: '9%' }, { label: c.w('ناو', 'Name'), bold: true }, { label: c.w('لق', 'Branch') }, { label: c.w('پسپۆڕی', 'Field') }, { label: c.w('زانکۆ', 'University') }, { label: c.w('دەرچوون', 'Graduated'), kind: 'num' }, { label: c.w('ئەندامبوون', 'Joined'), kind: 'ltr' }],
                  rows: rows.map((e, i) => [i + 1, e.keu_id, e.full_name, c.label('branches', e.branch_id), c.label('fields', e.field_id), c.label('universities', e.university_id), e.graduation_year, e.join_date_suly]),
                  empty: c.w('لەم ماوەیەدا کەس ئەندام نەبووە', 'Nobody joined in this period'),
                },
              ],
            };
          },
        },
        {
          key: 'fees-owed', name: l('قەرزاری ئابوونەی ساڵانە', 'Yearly fees owed'), hint: l('ئەو ئەندازیارانەی ساڵیان نەداوە', 'Engineers with unpaid years'), needs: ['payments.engineers.view'],
          filters: [
            { key: 'branch', label: l('لق', 'Branch'), kind: 'lookup', type: 'branches' },
            { key: 'rank', label: l('پلە', 'Rank'), kind: 'lookup', type: 'engineer-ranks' },
          ],
          async build(v) {
            type Owing = { id: number; keu_id: number; full_name: string; rank_id: number | null; branch_id: number | null; unpaid_years: number[]; owed: string; missing_fee: boolean };
            const r = await api.get<Page<Owing> & { meta: { owed: string; start_year: number } }>('/engineer-fees/owing', { per_page: 50000 });
            const rows = r.data.filter((e) => (!v.branch || e.branch_id === Number(v.branch)) && (!v.rank || e.rank_id === Number(v.rank)));
            const owed = sum(rows.map((e) => num(e.owed)));
            return {
              title: c.w('قەرزاری ئابوونەی ساڵانە', 'Yearly fees owed'),
              subtitle: [`${c.w('لە ساڵی', 'From')} ${r.meta.start_year}`, chosen(c, [[c.w('لق', 'Branch'), v.branch ? c.label('branches', Number(v.branch)) : ''], [c.w('پلە', 'Rank'), v.rank ? c.label('engineer-ranks', Number(v.rank)) : '']])].filter(Boolean).join(' · '),
              fileName: 'yearly-fees-owed',
              blocks: [
                { kind: 'cards', items: [{ label: c.w('ئەندازیار', 'Engineers'), value: c.number(rows.length), tone: 'bad' }, { label: c.w('کۆی قەرز', 'Total owed'), value: money(c, owed, 'IQD'), ltr: true, tone: 'bad' }, { label: c.w('پلەی بێ نرخ', 'Rank without price'), value: c.number(rows.filter((e) => e.missing_fee).length) }] },
                {
                  kind: 'table',
                  columns: [{ label: '#', kind: 'num', width: '6%' }, { label: c.w('ژمارە', 'KEU no.'), kind: 'ltr', width: '9%' }, { label: c.w('ناو', 'Name'), bold: true }, { label: c.w('پلە', 'Rank') }, { label: c.w('لق', 'Branch') }, { label: c.w('ساڵە نەدراوەکان', 'Unpaid years'), kind: 'ltr' }, { label: c.w('قەرز', 'Owed'), kind: 'num' }],
                  rows: rows.map((e, i) => [i + 1, e.keu_id, e.full_name, c.label('engineer-ranks', e.rank_id) || notSet, c.label('branches', e.branch_id), e.unpaid_years.join(', '), e.missing_fee ? { v: c.w('نرخ دیاری نەکراوە', 'No price'), tone: 'mute' } : money(c, e.owed, 'IQD')]),
                  foot: ['', '', c.w('کۆ', 'Total'), '', '', '', money(c, owed, 'IQD')],
                  empty: c.w('هیچ قەرزارێک نییە', 'Nobody owes'),
                },
              ],
            };
          },
        },
        {
          key: 'fees-owed-branches', name: l('قەرزاری ئابوونە بەپێی لق', 'Fees owed per branch'), hint: l('کۆی قەرز و ژمارەی قەرزاران لە هەر لقێک', 'Total owed and how many owe, per branch'), needs: ['payments.engineers.view'],
          filters: [
            { key: 'names', label: l('ناوەکانیش', 'With names'), kind: 'check', def: true },
            { key: 'min', label: l('لانیکەم ساڵی نەدراو', 'At least unpaid years'), kind: 'select', def: '1', options: ['1', '2', '3', '5'].map((n) => ({ value: n, label: l(n, n) })) },
          ],
          async build(v) {
            type Owing = { id: number; keu_id: number; full_name: string; rank_id: number | null; branch_id: number | null; unpaid_years: number[]; owed: string; missing_fee: boolean };
            const r = await api.get<Page<Owing> & { meta: { owed: string; start_year: number } }>('/engineer-fees/owing', { per_page: 50000, min_years: v.min || 1 });
            const rows = r.data.filter((e) => e.unpaid_years.length >= Number(v.min || 1));
            const byBranch = new Map<number | null, Owing[]>();
            rows.forEach((e) => byBranch.set(e.branch_id, [...(byBranch.get(e.branch_id) ?? []), e]));
            const groups = [...byBranch.entries()].map(([id, list]) => ({ id, list, owed: sum(list.map((e) => num(e.owed))), years: sum(list.map((e) => e.unpaid_years.length)) }))
              .sort((a, b) => b.owed - a.owed);
            const owed = sum(groups.map((g) => g.owed));
            const branchName = (id: number | null) => (id === null ? c.w('بێ لق', 'No branch') : c.label('branches', id));
            const detail = v.names === '1';
            return {
              title: c.w('قەرزاری ئابوونەی ساڵانە بەپێی لق', 'Yearly fees owed per branch'),
              subtitle: `${c.w('لە ساڵی', 'From')} ${r.meta.start_year}${Number(v.min) > 1 ? ` · ${c.w('لانیکەم', 'At least')} ${v.min} ${c.w('ساڵ', 'years')}` : ''}`,
              fileName: 'yearly-fees-owed-per-branch',
              blocks: [
                { kind: 'cards', items: [
                  { label: c.w('لق', 'Branches'), value: c.number(groups.length) },
                  { label: c.w('ئەندازیاری قەرزار', 'Engineers owing'), value: c.number(rows.length), tone: 'bad' },
                  { label: c.w('کۆی قەرز', 'Total owed'), value: money(c, owed, 'IQD'), ltr: true, tone: 'bad' },
                ] },
                {
                  kind: 'table', title: c.w('کورتە', 'Summary'),
                  columns: [{ label: c.w('لق', 'Branch'), bold: true }, { label: c.w('ئەندازیار', 'Engineers'), kind: 'num' }, { label: c.w('ساڵی نەدراو', 'Unpaid years'), kind: 'num' }, { label: c.w('قەرز', 'Owed'), kind: 'num' }, { label: '%', kind: 'num', width: '9%' }],
                  rows: groups.map((g) => [branchName(g.id), c.number(g.list.length), c.number(g.years), money(c, g.owed, 'IQD'), owed > 0 ? `${Math.round((g.owed / owed) * 100)}%` : '']),
                  foot: [c.w('کۆ', 'Total'), c.number(rows.length), c.number(sum(groups.map((g) => g.years))), money(c, owed, 'IQD'), '100%'],
                  empty: c.w('هیچ قەرزارێک نییە', 'Nobody owes'),
                },
                ...(detail ? groups.map((g) => ({
                  kind: 'table' as const, title: `${branchName(g.id)} · ${c.number(g.list.length)} ${c.w('ئەندازیار', 'engineers')} · ${money(c, g.owed, 'IQD')}`,
                  columns: [{ label: '#', kind: 'num' as const, width: '6%' }, { label: c.w('ژمارە', 'KEU no.'), kind: 'ltr' as const, width: '10%' }, { label: c.w('ناو', 'Name'), bold: true }, { label: c.w('پلە', 'Rank') }, { label: c.w('ساڵە نەدراوەکان', 'Unpaid years'), kind: 'ltr' as const }, { label: c.w('قەرز', 'Owed'), kind: 'num' as const }],
                  rows: g.list.map((e, i) => [i + 1, e.keu_id, e.full_name, c.label('engineer-ranks', e.rank_id) || notSet, e.unpaid_years.join(', '), e.missing_fee ? { v: c.w('نرخ دیاری نەکراوە', 'No price'), tone: 'mute' as const } : money(c, e.owed, 'IQD')]),
                  foot: ['', '', c.w('کۆ', 'Total'), '', '', money(c, g.owed, 'IQD')],
                })) : []),
              ],
            };
          },
        },
        {
          key: 'engineer-profile', name: l('زانیاری ئەندازیارێک', 'Engineer profile'), hint: l('وێنە، زانیاری، نووسینگە و ئابوونە', 'Photo, details, bureaus and fees'), needs: ['engineers.view'],
          filters: [
            { key: 'engineer', label: l('ئەندازیار', 'Engineer'), kind: 'engineer' },
            { key: 'photo', label: l('وێنە', 'Photo'), kind: 'check', def: true },
            { key: 'bureaus', label: l('نووسینگەکان', 'Bureaus'), kind: 'check', def: true },
            { key: 'fees', label: l('ئابوونەی ساڵانە', 'Yearly fees'), kind: 'check', def: true },
            { key: 'payments', label: l('پارەدانەکان', 'Payments'), kind: 'check', def: false },
          ],
          required: ['engineer'],
          async build(v) {
            type Eng = EngineerRow & { first_name: string; birthdate: string | null; birthdate_estimated: boolean; blood_group: string | null; id_type_id: number | null; national_id: string | null; email: string | null; address: string | null; city_id: number | null; sub_field_id: number | null; nationality_id: number | null; organization_id: number | null; photo_document_id: number | null; blacklisted: boolean; deceased_on: string | null };
            const e = (await api.get<Single<Eng>>(`/engineers/${v.engineer}`)).data;
            let photo: string | null = null;
            if (yes(v.photo) && e.photo_document_id && c.can('documents.engineers.view')) {
              try {
                const d = (await api.get<Single<Parameters<typeof fetchDoc>[0]>>(`/documents/${e.photo_document_id}`)).data;
                const blob = await fetchDoc(d);
                photo = await new Promise<string>((resolve) => { const fr = new FileReader(); fr.onload = () => resolve(String(fr.result)); fr.readAsDataURL(blob); });
              } catch { photo = null; }
            }
            const blocks: Block[] = [
              {
                kind: 'kv', photo: yes(v.photo) ? photo : undefined, items: [
                  [c.w('ژمارەی ئەندامێتی', 'KEU no.'), ltr(e.keu_id)], [c.w('ناوی تەواو', 'Full name'), { v: e.full_name, bold: true }],
                  [c.w('ڕەگەز', 'Gender'), gender(c, e.gender)], [c.w('لەدایکبوون', 'Born'), ltr(e.birthdate ? (e.birthdate_estimated ? e.birthdate.slice(0, 4) : e.birthdate) : '')],
                  [c.w('گرووپی خوێن', 'Blood group'), ltr(e.blood_group)], [c.w('ناسنامە', 'ID'), [c.label('id-types', e.id_type_id), e.national_id].filter(Boolean).join(' · ')],
                  [c.w('تەلەفۆن', 'Phone'), ltr(e.phone)], [c.w('ئیمەیڵ', 'Email'), ltr(e.email)],
                  [c.w('شار', 'City'), c.label('cities', e.city_id)], [c.w('ناونیشان', 'Address'), e.address],
                ],
              },
              { kind: 'heading', text: c.w('ئەندامێتی و خوێندن', 'Membership and education') },
              {
                kind: 'kv', box: true, items: [
                  [c.w('لق', 'Branch'), c.label('branches', e.branch_id)], [c.w('ئەندامە لە', 'Member since'), ltr(e.join_date_suly)],
                  [c.w('پلە', 'Rank'), c.label('engineer-ranks', e.rank_id) || notSet], [c.w('جۆری کار', 'Work type'), c.label('work-types', e.work_type_id)],
                  [c.w('زانکۆ', 'University'), c.label('universities', e.university_id)], [c.w('پسپۆڕی', 'Field'), [c.label('fields', e.field_id), c.label('fields', e.sub_field_id)].filter(Boolean).join(' / ')],
                  [c.w('ساڵی دەرچوون', 'Graduated'), e.graduation_year], [c.w('دۆخ', 'Status'), e.deceased ? { v: `${c.w('کۆچی دوایی کردووە', 'Deceased')} ${e.deceased_on ?? ''}`, tone: 'bad' } : e.blacklisted ? { v: c.w('لیستی ڕەش', 'Blacklisted'), tone: 'bad' } : c.w('ئاسایی', 'Normal')],
                ],
              },
            ];
            if (yes(v.bureaus) && c.can('bureaus.view')) {
              type M = { bureau: { keu_id: number; name: string }; role_id: number | null; work_time_id: number | null; joined_on: string | null; left_on: string | null; is_head: boolean };
              const h = (await api.get<Single<{ memberships: M[] }>>(`/engineers/${e.id}/bureau-history`)).data;
              blocks.push({
                kind: 'table', title: c.w('نووسینگەکان', 'Bureaus'),
                columns: [{ label: c.w('نووسینگە', 'Bureau'), bold: true }, { label: c.w('ڕۆڵ', 'Role') }, { label: c.w('کات', 'Work time') }, { label: c.w('بەشداربوون', 'Joined'), kind: 'ltr' }, { label: c.w('جیابوونەوە', 'Left') }],
                rows: h.memberships.map((m) => [`${m.bureau.keu_id} · ${m.bureau.name}`, c.label('bureau-member-roles', m.role_id), c.label('work-times', m.work_time_id), m.joined_on, m.left_on ? ltr(m.left_on) : { v: c.w('ئێستا ئەندامە', 'Current'), tone: 'ok' }]),
                empty: c.w('ئەندامی هیچ نووسینگەیەک نییە', 'Not a member of any bureau'),
              });
            }
            if (yes(v.fees) && c.can('payments.engineers.view')) {
              type Y = { year: number; rank_id: number | null; fee: string | null; state: string; payment: { receipt_no: string | null; paid_on: string } | null; old_receipt_no: string | null };
              const f = (await api.get<Single<{ years: Y[]; owed: string }>>(`/engineers/${e.id}/fees`)).data;
              const state = (s: string): Cell => s === 'paid' || s === 'old' ? { v: c.w('دراوە', 'Paid'), tone: 'ok' } : s === 'unpaid' ? { v: c.w('نەدراوە', 'Not paid'), tone: 'bad' } : { v: c.w('داهاتوو', 'Upcoming'), tone: 'mute' };
              blocks.push({
                kind: 'table', title: c.w('ئابوونەی ساڵانە', 'Yearly fees'),
                columns: [{ label: c.w('ساڵ', 'Year'), kind: 'num' }, { label: c.w('پلە', 'Rank') }, { label: c.w('نرخ', 'Fee'), kind: 'num' }, { label: c.w('دۆخ', 'Status') }, { label: c.w('وەسڵ', 'Receipt'), kind: 'ltr' }],
                rows: f.years.map((y) => [y.year, c.label('engineer-ranks', y.rank_id), y.fee ? money(c, y.fee, 'IQD') : '—', state(y.state), y.payment ? `${y.payment.receipt_no ?? ''} · ${y.payment.paid_on}` : y.old_receipt_no ?? '']),
              });
            }
            if (yes(v.payments) && c.can('payments.engineers.view')) {
              const p = (await api.get<Page<Payment>>(`/engineers/${e.id}/payments`, { per_page: 500 })).data;
              blocks.push(paymentsTable(c, c.w('پارەدانەکان', 'Payments'), p.filter((x) => !x.voided), false));
            }
            blocks.push(sign([l('ئامادەکار', 'Prepared by'), l('واژوو و مۆر', 'Signature and stamp')]));
            return { title: c.w('زانیاری ئەندازیار', 'Engineer profile'), subtitle: `${e.keu_id} · ${e.full_name}`, fileName: `engineer-${e.keu_id}`, blocks };
          },
        },
      ],
    },
    {
      key: 'bureaus', name: l('نووسینگەکان', 'Bureaus'), icon: 'building', reports: [
        {
          key: 'bureau-list', name: l('لیستی نووسینگەکان', 'Bureau list'), hint: l('بە پێی دۆخ و جۆر', 'By status and type'), needs: ['bureaus.view'],
          filters: [
            { key: 'status', label: l('دۆخ', 'Status'), kind: 'lookup', type: 'bureau-statuses' },
            { key: 'type', label: l('جۆر', 'Type'), kind: 'lookup', type: 'bureau-types' },
            { key: 'branch', label: l('لق', 'Branch'), kind: 'lookup', type: 'branches' },
          ],
          async build(v) {
            const rows = (await api.get<Page<Bureau>>('/bureaus', { ...BIG, sort: 'keu_id', ...filterParams([['status_id', v.status], ['type_id', v.type], ['branch_id', v.branch]]) })).data;
            return {
              title: c.w('لیستی نووسینگەکان', 'Bureau list'), orientation: 'landscape',
              subtitle: [chosen(c, [[c.w('دۆخ', 'Status'), v.status ? c.label('bureau-statuses', Number(v.status)) : ''], [c.w('جۆر', 'Type'), v.type ? c.label('bureau-types', Number(v.type)) : ''], [c.w('لق', 'Branch'), v.branch ? c.label('branches', Number(v.branch)) : '']]), `${c.number(rows.length)} ${c.w('نووسینگە', 'bureaus')}`].filter(Boolean).join(' · '),
              fileName: 'bureau-list',
              blocks: [{
                kind: 'table',
                columns: [{ label: '#', kind: 'num', width: '5%' }, { label: c.w('ژمارە', 'No.'), kind: 'ltr', width: '6%' }, { label: c.w('نووسینگە', 'Bureau'), bold: true }, { label: c.w('خاوەن', 'Owner') }, { label: c.w('جۆر', 'Type') }, { label: c.w('دۆخ', 'Status') }, { label: c.w('بوارەکان', 'Fields') }, { label: c.w('تەلەفۆن', 'Phone'), kind: 'ltr' }],
                rows: rows.map((b, i) => [i + 1, b.keu_id, b.name, b.owner?.full_name ?? b.owner_name, c.label('bureau-types', b.type_id), c.label('bureau-statuses', b.status_id), b.fields.map((f) => c.label('fields', f)).join('، '), b.phone]),
                empty: c.w('هیچ نووسینگەیەک نییە', 'No bureaus'),
              }],
            };
          },
        },
        {
          key: 'bureaus-by-group', name: l('ژمارەی نووسینگەکان بە پێی گرووپ', 'Bureaus by group'), hint: l('دۆخ، جۆر، لق، بوار', 'Status, type, branch, field'), needs: ['bureaus.view'],
          filters: [{ key: 'group', label: l('گرووپ بە پێی', 'Group by'), kind: 'select', def: 'status', options: BUREAU_GROUPS.map((g) => ({ value: g.value, label: g.label })) }],
          async build(v) {
            const g = BUREAU_GROUPS.find((x) => x.value === v.group) ?? BUREAU_GROUPS[0];
            const rows = (await api.get<Single<{ rows: Record<string, number | null>[] }>>('/reports/bureaus', { group: g.value })).data.rows;
            const total = sum(rows.map((r) => r.count ?? 0));
            const groupLabel = c.w(g.label.ku, g.label.en);
            return {
              title: `${c.w('ژمارەی نووسینگەکان بە پێی', 'Bureaus by')} ${groupLabel}`,
              subtitle: g.value === 'field' ? c.w('نووسینگەیەک چەند بوارێکی هەبێت لە هەر یەکێکیاندا دەژمێردرێت', 'A bureau with several fields counts in each') : undefined,
              fileName: `bureaus-by-${g.value}`,
              blocks: [{
                kind: 'table',
                columns: [{ label: '#', kind: 'num', width: '6%' }, { label: groupLabel }, { label: c.w('ژمارە', 'Count'), kind: 'num', bold: true }, { label: '%', kind: 'num' }],
                rows: rows.map((r, i) => [i + 1, r[g.value] === null || r[g.value] === undefined ? notSet : c.label(g.lookup, r[g.value]), c.number(r.count ?? 0), pct(r.count ?? 0, total)]),
                foot: g.value === 'field' ? undefined : ['', c.w('کۆی گشتی', 'Total'), c.number(total), '100'],
              }],
            };
          },
        },
        {
          key: 'bureau-profile', name: l('زانیاری نووسینگەیەک', 'Bureau profile'), hint: l('بوار، سەرۆکی پسپۆری، ئەندامان، پرۆژە', 'Fields, heads, members, projects'), needs: ['bureaus.view'],
          filters: [
            { key: 'bureau', label: l('نووسینگە', 'Bureau'), kind: 'bureau' },
            { key: 'members', label: l('ئەندامان', 'Members'), kind: 'check', def: true },
            { key: 'projects', label: l('پرۆژەکان', 'Projects'), kind: 'check', def: true },
            { key: 'payments', label: l('پارەدانەکان', 'Payments'), kind: 'check', def: false },
          ],
          required: ['bureau'],
          async build(v) {
            type FieldRow = { field_id: number; heads: { full_name?: string; engineer?: { full_name: string } }[] };
            type Full = Omit<Bureau, 'fields'> & { email: string | null; address: string | null; note: string | null; members_count: number; fields: FieldRow[] };
            const b = (await api.get<Single<Full>>(`/bureaus/${v.bureau}`)).data;
            const headName = (f: FieldRow) => f.heads.map((h) => h.engineer?.full_name ?? h.full_name ?? '').filter(Boolean).join('، ');
            const blocks: Block[] = [
              {
                kind: 'kv', items: [
                  [c.w('خاوەن', 'Owner'), { v: b.owner?.full_name ?? b.owner_name, bold: true }], [c.w('تەلەفۆن', 'Phone'), ltr(b.phone)],
                  [c.w('جۆر', 'Type'), c.label('bureau-types', b.type_id)], [c.w('دۆخ', 'Status'), c.label('bureau-statuses', b.status_id)],
                  [c.w('ئیمەیڵ', 'Email'), ltr(b.email)], [c.w('لق', 'Branch'), c.label('branches', b.branch_id)],
                  [c.w('ناونیشان', 'Address'), b.address], [c.w('ئەندامان', 'Members'), b.members_count],
                ],
              },
              {
                kind: 'table', title: c.w('بوارەکان و سەرۆکی پسپۆری', 'Fields and Head of Department'),
                columns: [{ label: c.w('بوار', 'Field'), width: '35%' }, { label: c.w('سەرۆکی پسپۆری', 'Head of Department') }],
                rows: b.fields.map((f) => [c.label('fields', f.field_id), headName(f) || (b.needs_head ? { v: c.w('دیاری نەکراوە', 'Missing'), tone: 'bad' } : '—')]),
                empty: c.w('هیچ بوارێک نییە', 'No fields'),
              },
            ];
            if (yes(v.members)) {
              type Member = { engineer: { keu_id: number; full_name: string; field_id: number | null }; role_id: number | null; work_time_id: number | null; joined_on: string | null; current: boolean; is_head: boolean };
              const ms = (await api.get<Page<Member>>(`/bureaus/${b.id}/members`, BIG)).data.filter((m) => m.current);
              blocks.push({
                kind: 'table', title: `${c.w('ئەندامان', 'Members')} (${c.number(ms.length)})`,
                columns: [{ label: c.w('ژمارە', 'KEU no.'), kind: 'ltr', width: '9%' }, { label: c.w('ناو', 'Name'), bold: true }, { label: c.w('ڕۆڵ', 'Role') }, { label: c.w('پسپۆڕی', 'Field') }, { label: c.w('کات', 'Work time') }, { label: c.w('بەشداربوون', 'Joined'), kind: 'ltr' }],
                rows: ms.map((m) => [m.engineer.keu_id, m.engineer.full_name, c.label('bureau-member-roles', m.role_id), c.label('fields', m.engineer.field_id), c.label('work-times', m.work_time_id), m.joined_on]),
                empty: c.w('هیچ ئەندامێک نییە', 'No members'),
              });
            }
            if (yes(v.projects) && c.can('supervision.view')) {
              const ps = worksOf((await api.get<Page<ProjectRow>>('/projects', { ...BIG, sort: '-start_date', bureau_id: b.id })).data).filter((x) => x.bureau.id === b.id);
              blocks.push({
                kind: 'table', title: `${c.w('پرۆژەکان', 'Projects')} (${c.number(new Set(ps.map((x) => x.project.id)).size)})`,
                columns: [{ label: c.w('کۆد', 'Code'), kind: 'ltr', width: '11%' }, { label: c.w('پرۆژە', 'Project'), bold: true }, { label: c.w('کار', 'Work') }, { label: c.w('شوێن', 'Location') }, { label: c.w('دۆخ', 'Status') }, { label: c.w('دەستپێک', 'Start'), kind: 'ltr' }, { label: c.w('باج', 'Tax'), kind: 'num' }, { label: c.w('ماوە', 'Remaining'), kind: 'num' }],
                rows: ps.map((x) => [x.project.code, x.project.name, workName(c, x.tax_kind), x.project.location, c.label('project-statuses', x.project.status_id), x.project.start_date, x.tax ? money(c, x.tax, x.currency) : '—', num(x.remaining) > 0 ? { v: money(c, x.remaining, x.currency), tone: 'bad' } : '—']),
                empty: c.w('هیچ پرۆژەیەک نییە', 'No projects'),
              });
            }
            if (yes(v.payments) && c.can('payments.bureaus.view')) {
              const p = (await api.get<Page<Payment>>(`/bureaus/${b.id}/payments`, { per_page: 500 })).data;
              blocks.push(paymentsTable(c, c.w('پارەدانەکان', 'Payments'), p.filter((x) => !x.voided), false));
            }
            return { title: `${c.w('نووسینگەی', 'Bureau')} ${b.name} · ${b.keu_id}`, subtitle: [c.label('bureau-types', b.type_id), c.label('bureau-statuses', b.status_id)].filter(Boolean).join(' · '), fileName: `bureau-${b.keu_id}`, blocks };
          },
        },
        {
          key: 'subscriptions', name: l('نوێکردنەوەی ساڵانەی نووسینگەکان', 'Yearly bureau renewals'), hint: l('یەک ساڵ، چەند ساڵێک یان هەموو ساڵەکان', 'One year, a range or all years'), needs: ['bureaus.view'],
          filters: [
            { key: 'period', label: l('ساڵەکان', 'Years'), kind: 'years' },
            { key: 'status', label: l('پیشاندان', 'Show'), kind: 'select', def: 'owing', wide: true, when: (v) => !isTotals(v), options: Object.entries(RENEWALS).map(([value, label]) => ({ value, label })) },
            { key: 'layout', label: l('شێوازی ڕاپۆرت', 'Layout'), kind: 'select', def: 'owed', when: (v) => v.period !== 'one', options: [{ value: 'owed', label: l('ساڵە قەرزەکان', 'Years owed') }, { value: 'grid', label: l('ساڵ بە ساڵ', 'Year by year') }, { value: 'totals', label: l('کۆی ساڵەکان', 'Totals by year') }] },
            { key: 'atLeast', label: l('لانیکەم قەرزاری', 'Owes at least'), kind: 'select', def: '1', when: (v) => v.period !== 'one' && !isTotals(v) && (v.status === 'owing' || v.status === 'unpaid'), options: [{ value: '1', label: l('1 ساڵ', '1 year') }, { value: '2', label: l('2 ساڵ', '2 years') }, { value: '3', label: l('3 ساڵ', '3 years') }] },
            { key: 'bureauStatus', label: l('دۆخی نووسینگە', 'Bureau status'), kind: 'lookup', type: 'bureau-statuses' },
            { key: 'type', label: l('جۆری نووسینگە', 'Bureau type'), kind: 'lookup', type: 'bureau-types' },
            { key: 'sort', label: l('ڕیزکردن', 'Sort by'), kind: 'select', def: 'no', when: (v) => !isTotals(v), options: [{ value: 'no', label: l('ژمارەی نووسینگە', 'Bureau number') }, { value: 'amount', label: l('زۆرترین قەرز', 'Most owed') }, { value: 'years', label: l('زۆرترین ساڵ', 'Most years owed') }] },
          ],
          async build(v) {
            const { meta } = await fetchLedger({ rows: 0 });
            const one = v.period === 'one';
            const [from, to] = one ? [Number(v.year), Number(v.year)] : v.period === 'all' ? [meta.first_year, meta.this_year] : [Number(v.from), Number(v.to)].sort((a, b) => a - b);
            const { rows: ledger } = await fetchLedger({ from: Math.min(from, meta.first_year), to: Math.max(to, meta.this_year) });
            const years = Array.from({ length: to - from + 1 }, (_, i) => from + i);
            const inList = ledger
              .filter((r) => (!v.bureauStatus || r.bureau.status_id === Number(v.bureauStatus)) && (!v.type || r.bureau.type_id === Number(v.type)))
              .map((r) => ({ ...r, all: r.years, years: r.years.filter((y) => y.year >= from && y.year <= to) }));
            type Row = (typeof inList)[number];

            const match = (y: LedgerYear) => (v.status === 'owing' ? owes(y) : v.status === 'all' ? y.state !== 'none' : y.state === v.status);
            const owing = v.status === 'owing' || v.status === 'unpaid';
            /** The years that make up the debt shown: only the kind of debt that was asked for. */
            const debts = (r: Row) => r.years.filter((y) => owes(y) && (!(v.status === 'unpaid' || v.status === 'partly_paid') || isTotals(v) || match(y)));
            const debt = (r: Row) => sum(debts(r).map((y) => y.remaining ?? 0));
            const total = (rs: Row[]) => cash(rs.flatMap(debts), 'remaining', c.number);
            const amount = (ys: LedgerYear[], what: 'due' | 'paid' | 'remaining') => cash(ys, what, c.number);

            const period = one ? `${c.w('ساڵی', '')} ${from}`.trim() : v.period === 'all' ? c.w('هەموو ساڵەکان', 'all years') : `${from} - ${to}`;
            const narrowed = chosen(c, [[c.w('دۆخی نووسینگە', 'Bureau status'), v.bureauStatus ? c.label('bureau-statuses', Number(v.bureauStatus)) : ''], [c.w('جۆر', 'Type'), v.type ? c.label('bureau-types', Number(v.type)) : '']]);
            const file = `renewals-${from === to ? from : `${from}-${to}`}-${isTotals(v) ? 'totals' : v.status}`;
            /** Unpaid years with no price in the price list are named, but cannot be in the amounts. */
            const noPrice = (rs: Row[]): Block[] => {
              const n = unpriced(rs.flatMap(debts));
              return n ? [{ kind: 'note', text: c.w(`* ${c.number(n)} ساڵی نەدراو نرخی بۆ دانەنراوە، بۆیە لە بڕی قەرزدا نییە. نرخەکان لە «نووسینگەکان > نرخەکان» دابنێ.`, `* ${c.number(n)} unpaid years have no price, so they are not in the amounts. Set the prices in Bureaus > Prices.`) }] : [];
            };

            if (isTotals(v)) {
              const per = years.map((year) => {
                const ys = inList.flatMap((r) => r.years.filter((y) => y.year === year && y.state !== 'none'));
                const n = (s: YearState) => ys.filter((y) => y.state === s).length;
                return { year, ys, due: ys.length - n('hold'), paid: n('paid'), part: n('partly_paid'), unpaid: n('unpaid'), hold: n('hold') };
              });
              const ys = per.flatMap((x) => x.ys);
              // Shares are of the amounts in IQD: currencies are never added together.
              const iqd = (list: LedgerYear[], what: 'due' | 'paid' | 'remaining') => sum(list.filter((y) => y.currency === 'IQD').map((y) => y[what] ?? 0));
              // No share when some of the amounts are not known.
              const share = (part: LedgerYear[]) => (unpriced(ys) ? '—' : `${pct(iqd(part, 'remaining'), iqd(ys, 'remaining'))}%`);
              const collected = (of: LedgerYear[]) => (unpriced(of) || !iqd(of, 'due') ? '—' : `${pct(iqd(of, 'paid'), iqd(of, 'due'))}%`);
              const group = (label: string, rs: Row[]): Cell[] => { const d = rs.flatMap(debts); return [label, c.number(rs.length), amount(d, 'remaining'), share(d)]; };
              const debtors = inList.filter((r) => debts(r).length);
              const columns = (first: string): Column[] => [{ label: first, bold: true }, { label: c.w('نووسینگە', 'Bureaus'), kind: 'num' }, { label: c.w('ماوە', 'Still owed'), kind: 'num' }, { label: c.w('بەشی لە کۆی قەرز', 'Share of the debt'), kind: 'num' }];
              const statuses = [...new Set(debtors.map((r) => r.bureau.status_id))].map((id) => ({ id, rows: debtors.filter((r) => r.bureau.status_id === id) })).sort((a, b) => b.rows.length - a.rows.length);
              const byCount = [...new Set(debtors.map((r) => debts(r).length))].sort((a, b) => a - b);
              return {
                title: `${c.w('کۆی نوێکردنەوەی نووسینگەکان', 'Bureau renewals, totals by year')} · ${period}`, orientation: 'landscape', subtitle: narrowed || `${c.number(inList.length)} ${c.w('نووسینگە', 'bureaus')}`, fileName: file,
                blocks: [
                  { kind: 'cards', items: [
                    { label: c.w('داواکراو', 'Fee due'), value: cash(ys, 'due', c.number), ltr: true }, { label: c.w('وەرگیراو', 'Collected'), value: cash(ys, 'paid', c.number), ltr: true, tone: 'ok' },
                    { label: c.w('ماوە', 'Still owed'), value: cash(ys, 'remaining', c.number), ltr: true, tone: 'bad' }, { label: c.w('ڕێژەی وەرگرتن', 'Collected share'), value: collected(ys), ltr: true }] },
                  { kind: 'table', title: c.w('ساڵ بە ساڵ', 'Year by year'),
                    columns: [{ label: c.w('ساڵ', 'Year'), kind: 'ltr', bold: true }, { label: c.w('دەبێت نوێ بکەنەوە', 'Must renew'), kind: 'num' }, { label: c.w('نوێکراوەتەوە', 'Renewed'), kind: 'num' }, { label: c.w('بەشێکی ماوە', 'Partly paid'), kind: 'num' }, { label: c.w('نوێ نەکراوەتەوە', 'Not renewed'), kind: 'num' }, { label: c.w('هەڵپەسێردراو', 'On hold'), kind: 'num' }, { label: c.w('داواکراو', 'Fee due'), kind: 'num' }, { label: c.w('وەرگیراو', 'Collected'), kind: 'num' }, { label: c.w('ماوە', 'Still owed'), kind: 'num' }, { label: '%', kind: 'num' }],
                    rows: per.map((x) => [x.year, c.number(x.due), { v: c.number(x.paid), tone: 'ok' }, { v: c.number(x.part), tone: x.part ? 'warn' : undefined }, { v: c.number(x.unpaid), tone: x.unpaid ? 'bad' : undefined }, x.hold ? c.number(x.hold) : '—', cash(x.ys, 'due', c.number), cash(x.ys, 'paid', c.number), { v: cash(x.ys, 'remaining', c.number), tone: x.ys.some(owes) ? 'bad' : undefined }, collected(x.ys)]),
                    foot: [c.w('کۆ', 'Total'), '', '', '', '', '', cash(ys, 'due', c.number), cash(ys, 'paid', c.number), cash(ys, 'remaining', c.number), collected(ys)] },
                  { kind: 'table', title: c.w('نووسینگەکان بەپێی ژمارەی ساڵە قەرزەکان', 'Bureaus by number of years owed'), columns: columns(c.w('قەرزاری', 'Owes')),
                    rows: byCount.map((n) => group(c.w(`${n} ساڵ`, `${n} year${n > 1 ? 's' : ''}`), debtors.filter((r) => debts(r).length === n))), empty: c.w('هیچ قەرزێک نییە', 'Nothing is owed') },
                  { kind: 'table', title: c.w('قەرز بەپێی دۆخی نووسینگە', 'Debt by bureau status'), columns: columns(c.w('دۆخ', 'Status')), rows: statuses.map((s) => group(c.label('bureau-statuses', s.id), s.rows)), empty: c.w('هیچ قەرزێک نییە', 'Nothing is owed') },
                  ...noPrice(inList),
                ],
              };
            }

            let rows = inList.filter((r) => r.years.some(match));
            if (!one && owing) rows = rows.filter((r) => r.years.filter(match).length >= Number(v.atLeast || 1));
            const owedYears = (r: Row) => r.years.filter(owes).length;
            if (v.sort === 'amount') rows = [...rows].sort((a, b) => debt(b) - debt(a) || owedYears(b) - owedYears(a));
            if (v.sort === 'years') rows = [...rows].sort((a, b) => owedYears(b) - owedYears(a) || debt(b) - debt(a));
            const shown = RENEWALS[v.status] ?? RENEWALS.all;
            /** For the right-click menu: a payment opens on the oldest year owed. */
            const doc = { orientation: 'landscape' as const, bureaus: rows.map((r) => ({ id: r.bureau.id, keu_id: r.bureau.keu_id, name: r.bureau.name, status_id: r.bureau.status_id, owes: (one ? r.years : r.all).find(owes)?.year })) };
            const rowRefs = rows.map((r) => r.bureau.id);
            const status = (r: Row): Cell => ({ v: c.label('bureau-statuses', r.bureau.status_id), tone: r.kind === 'active' ? undefined : r.kind === 'hold' ? 'mute' : 'warn' });
            const first = (r: Row, i: number): Cell[] => [i + 1, r.bureau.keu_id, r.bureau.name];
            const firstColumns: Column[] = [{ label: '#', kind: 'num', width: '4%' }, { label: c.w('ژمارە', 'No.'), kind: 'ltr', width: '6%' }, { label: c.w('نووسینگە', 'Bureau'), bold: true }];
            // Two numbers in one field go under each other, so the column stays narrow.
            const phone = (r: Row) => { const all = (r.bureau.phone ?? '').split(/\s*[-/،,]\s*/); return all.every((x) => x.replace(/\D/g, '').length >= 7) ? all.join(',\n') : r.bureau.phone; };
            const who = (r: Row): Cell[] => [r.bureau.owner, `${c.label('bureau-types', r.bureau.type_id)} · ${r.bureau.fields}`, phone(r), status(r)];
            const whoColumns: Column[] = [{ label: c.w('خاوەن', 'Owner') }, { label: c.w('جۆر · بوار', 'Type · fields'), width: '11%' }, { label: c.w('تەلەفۆن', 'Phone'), kind: 'ltr' }, { label: c.w('دۆخ', 'Status') }];
            const empty = c.w('هیچ نووسینگەیەک نییە', 'No bureaus');
            const count = `${c.number(rows.length)} ${c.w('نووسینگە', 'bureaus')}`;

            if (one) {
              const n = (s: YearState) => inList.filter((r) => r.years[0]?.state === s).length;
              const held = v.status === 'hold';
              const word: Record<YearState, Cell> = { paid: { v: c.w('دراوە', 'Paid'), tone: 'ok' }, partly_paid: { v: c.w('بەشێک', 'Partly'), tone: 'warn' }, unpaid: { v: c.w('نەدراوە', 'Not paid'), tone: 'bad' }, hold: { v: c.w('لێخۆشبوو', 'No fee'), tone: 'mute' }, none: '—' };
              // A dash beside an unpaid year reads as "paid": say that this is the only year owed.
              const others = (r: Row): Cell => {
                const ys = r.all.filter((y) => y.year !== from && owes(y)).map((y) => String(y.year));
                if (ys.length) return { v: ys.join('، '), chips: ys.map((y) => ({ v: y, tone: 'bad' as const })) };

                return owes(r.years[0]) ? { v: c.w(`تەنها ${from}`, `only ${from}`), tone: 'mute' } : '—';
              };
              return {
                ...doc, title: `${c.w('نوێکردنەوەی', 'Renewals')} ${period} · ${c.w(shown.ku, shown.en)}`, subtitle: [narrowed, count].filter(Boolean).join(' · '), fileName: file,
                blocks: [
                  { kind: 'cards', items: [
                    { label: c.w('نوێکراوەتەوە', 'Renewed'), value: c.number(n('paid')), tone: 'ok' },
                    { label: c.w(`قەرزار (${n('unpaid')} نەدراو + ${n('partly_paid')} بەشێکی ماوە)`, `Payment not done (${n('unpaid')} not paid + ${n('partly_paid')} partly)`), value: c.number(n('unpaid') + n('partly_paid')), tone: 'bad' },
                    { label: c.w('هەڵپەسێردراو، پارەی لێ وەرناگیرێت', 'On hold, no fee'), value: c.number(n('hold')) },
                    { label: c.w('کۆی قەرز', 'Total owed'), value: cash(inList.flatMap((r) => r.years.filter(owes)), 'remaining', c.number), ltr: true, tone: 'bad' }] },
                  { kind: 'table', rowRefs, empty,
                    columns: [...firstColumns, ...whoColumns,
                      ...(held ? [{ label: c.w('ساڵانی هەڵپەساردن', 'Years on hold'), kind: 'ltr' as const }] : [{ label: c.w('نرخی ساڵ', "Year's price"), kind: 'num' as const }, { label: c.w('دراو', 'Paid'), kind: 'num' as const }, { label: c.w('ماوە', 'Remaining'), kind: 'num' as const }]),
                      { label: c.w('نوێکردنەوە', 'Renewal') }, { label: c.w('ساڵی تری قەرز', 'Other years owed'), width: '13%' }],
                    rows: rows.map((r, i) => {
                      const y = r.years[0];
                      const amounts: Cell[] = held ? [r.hold_years.join(', ')] : y.state === 'hold' ? ['—', '—', '—'] : [amount([y], 'due'), y.paid ? amount([y], 'paid') : '—', y.remaining ? { v: amount([y], 'remaining'), tone: 'bad' } : '—'];
                      return [...first(r, i), ...who(r), ...amounts, word[y.state], others(r)];
                    }),
                    foot: held || !rows.length ? undefined : ['', '', c.w('کۆ', 'Total'), '', '', '', '', ...(['due', 'paid', 'remaining'] as const).map((what) => cash(rows.flatMap((r) => r.years), what, c.number)), '', ''] },
                  ...(held ? [] : noPrice(rows)),
                ],
              };
            }

            const cards: Block = { kind: 'cards', items: [
              { label: c.w('نووسینگە لەم لیستەدا', 'Bureaus in this list'), value: c.number(rows.length) },
              { label: c.w('کۆی ساڵە قەرزەکان', 'Years owed in total'), value: c.number(sum(rows.map(owedYears))), tone: 'bad' },
              { label: c.w('قەرزاری 3 ساڵ یان زیاتر', 'Owe 3 years or more'), value: c.number(rows.filter((r) => owedYears(r) >= 3).length), tone: 'bad' },
              { label: c.w('کۆی قەرز', 'Total owed'), value: total(rows), ltr: true, tone: 'bad' }] };
            const title = `${c.w('نوێکردنەوەی نووسینگەکان', 'Bureau renewals')} · ${period} · ${c.w(shown.ku, shown.en)}`;
            const subtitle = [narrowed, owing && Number(v.atLeast) > 1 ? c.w(`لانیکەم ${v.atLeast} ساڵ`, `at least ${v.atLeast} years`) : '', count].filter(Boolean).join(' · ');
            const owed = (r: Row): Cell => (debts(r).length ? { v: amount(debts(r), 'remaining'), bold: true } : '—');

            if (v.layout === 'grid') {
              const cell = (y: LedgerYear | undefined): Cell => {
                if (!y || y.state === 'none') return { v: '—', tone: 'mute' };
                if (y.state === 'paid') return { v: c.w('دراوە', 'Paid'), tone: 'ok' };
                if (y.state === 'hold') return { v: c.w('هەڵپەسێردراو', 'On hold'), tone: 'mute' };
                if (y.state === 'partly_paid') return { v: `${c.number(y.remaining ?? 0)} ${c.w('بەشێک', 'part')}`, tone: 'warn' };
                return y.remaining === null ? { v: c.w('نەدراوە', 'Not paid'), tone: 'bad', ltr: true } : { v: c.number(y.remaining), tone: 'bad', ltr: true };
              };
              const inYear = (year: number) => rows.flatMap((r) => r.years.filter((y) => y.year === year && owes(y)));
              return { ...doc, title, subtitle, fileName: `${file}-grid`, blocks: [cards, {
                kind: 'table', rowRefs, empty,
                columns: [...firstColumns, { label: c.w('تەلەفۆن', 'Phone'), kind: 'ltr' }, { label: c.w('دۆخ', 'Status') }, ...years.map((y) => ({ label: String(y) })), { label: c.w('ساڵ', 'Years'), kind: 'num' }, { label: c.w('کۆی قەرز', 'Total owed'), kind: 'num' }],
                rows: rows.map((r, i) => [...first(r, i), phone(r), status(r), ...years.map((y) => cell(r.years.find((x) => x.year === y))), owedYears(r) || '—', owed(r)]),
                foot: rows.length ? ['', '', c.w('کۆی قەرز', 'Total owed'), '', '', ...years.map((y) => ({ v: cash(inYear(y), 'remaining', c.number).replace(/ IQD$/, ''), ltr: true })), c.number(sum(rows.map(owedYears))), total(rows)] : undefined,
              }, { kind: 'note', text: c.w('ژمارەی سوور: هیچی نەداوە · بەشێک: بەشێکی داوە و ئەوەندەی ماوە · هەڵپەسێردراو: ئەو ساڵە پارەی لێ وەرناگیرێت · —: ئەو ساڵە پارەی لەسەر نییە', 'Red: nothing paid · part: part paid, this much is left · On hold: no fee that year · —: no fee due that year') }, ...noPrice(rows)] };
            }

            const TONES: Partial<Record<YearState, Tone>> = { unpaid: 'bad', partly_paid: 'warn', paid: 'ok' };
            const chip = (y: LedgerYear) => ({ v: y.state === 'partly_paid' ? `${y.year} ${c.w('بەشێک', 'part')}` : String(y.year), tone: TONES[y.state] ?? ('mute' as Tone) });
            const debtList = owing || v.status === 'partly_paid';
            return { ...doc, title, subtitle, fileName: file, blocks: [cards, {
              kind: 'table', rowRefs, empty,
              columns: [...firstColumns, ...whoColumns, { label: debtList ? c.w('قەرزاری ساڵەکانی', 'Owes') : c.w('ساڵەکان', 'Years'), width: '22%' }, { label: c.w('ساڵ', 'Years'), kind: 'num' }, { label: c.w('کۆی قەرز', 'Total owed'), kind: 'num' }],
              rows: rows.map((r, i) => { const chips = r.years.filter(match).map(chip); return [...first(r, i), ...who(r), { v: chips.map((x) => x.v).join(' - '), chips }, chips.length, owed(r)]; }),
              foot: rows.length ? ['', '', c.w('کۆ', 'Total'), '', '', '', '', '', c.number(sum(rows.map((r) => r.years.filter(match).length))), total(rows)] : undefined,
            }, ...(debtList ? [{ kind: 'note' as const, text: c.w('بەشێک: بەشێکی ئەو ساڵەی داوە و بەشێکی ماوە. ساڵی هەڵپەسێردراو لەم لیستەدا نییە، چونکە پارەی لێ وەرناگیرێت.', 'part: some of that year is paid, the rest is owed. Years on hold are not listed, because no fee is due for them.') }] : []), ...noPrice(rows)] };
          },
        },
        {
          key: 'bureau-statement', name: l('کەشفی حسابی نووسینگە', 'Bureau account statement'), hint: l('هەموو ساڵەکان، پارەدانەکان و دۆخەکان', 'Every year, payments and status periods'), needs: ['bureaus.view'],
          filters: [{ key: 'bureau', label: l('نووسینگە', 'Bureau'), kind: 'bureau' }],
          required: ['bureau'],
          async build(v) {
            const { row: r } = await fetchAccount(Number(v.bureau));
            const ys = r.years.filter((y) => y.state !== 'none').reverse();
            const debts = ys.filter(owes);
            const cell = (y: LedgerYear, what: 'due' | 'paid' | 'remaining') => (y[what] ? money(c, y[what], y.currency) : '—');
            const word: Record<YearState, Cell> = { paid: { v: c.w('دراوە', 'Paid'), tone: 'ok' }, partly_paid: { v: c.w('بەشێکی ماوە', 'Partly paid'), tone: 'warn' }, unpaid: { v: c.w('نەدراوە', 'Not paid'), tone: 'bad' }, hold: { v: c.w('هەڵپەسێردراو، لێخۆشبوو', 'On hold, no fee'), tone: 'mute' }, none: '—' };
            const kind = (p: Period) => c.label('bureau-statuses', c.list('bureau-statuses').find((e) => e.kind === p.kind)?.id);
            return {
              title: `${c.w('کەشفی حسابی نووسینگەی', 'Account statement')} ${r.bureau.name} · ${r.bureau.keu_id}`, subtitle: c.w('نوێکردنەوەی ساڵانە', 'Yearly renewals'), fileName: `statement-${r.bureau.keu_id}`,
              blocks: [
                { kind: 'kv', box: true, items: [[c.w('خاوەن', 'Owner'), { v: r.bureau.owner, bold: true }], [c.w('تەلەفۆن', 'Phone'), ltr(r.bureau.phone)], [c.w('جۆر', 'Type'), c.label('bureau-types', r.bureau.type_id)], [c.w('بوار', 'Fields'), r.bureau.fields], [c.w('دۆخ', 'Status'), c.label('bureau-statuses', r.bureau.status_id)], [c.w('بەرواری تۆمارکردن', 'Registered'), ltr(r.bureau.registered)]] },
                { kind: 'cards', items: [{ label: c.w('ساڵە قەرزەکان', 'Years owed'), value: debts.map((y) => y.year).reverse().join(' - ') || '—', ltr: true, tone: debts.length ? 'bad' : 'ok' }, { label: c.w('کۆی دراو', 'Total paid'), value: cash(ys, 'paid', c.number), ltr: true, tone: 'ok' }, { label: c.w('کۆی قەرز', 'Total owed'), value: cash(debts, 'remaining', c.number), ltr: true, tone: debts.length ? 'bad' : 'ok' }] },
                { kind: 'table', title: c.w('ساڵ بە ساڵ', 'Year by year'), columns: [{ label: c.w('ساڵ', 'Year'), kind: 'ltr', bold: true }, { label: c.w('دۆخی ساڵەکە', 'State') }, { label: c.w('نرخی ساڵ', "Year's price"), kind: 'num' }, { label: c.w('دراو', 'Paid'), kind: 'num' }, { label: c.w('ماوە', 'Remaining'), kind: 'num' }, { label: c.w('ژمارەی وەسڵ', 'Receipt no.'), kind: 'ltr' }, { label: c.w('بەرواری پارەدان', 'Paid on'), kind: 'ltr' }],
                  rows: ys.map((y) => [y.year, word[y.state], cell(y, 'due'), cell(y, 'paid'), { v: cell(y, 'remaining'), tone: y.remaining ? 'bad' : undefined }, y.receipt_no ?? '—', y.paid_on ?? '—']),
                  foot: ys.length ? [c.w('کۆ', 'Total'), '', cash(ys, 'due', c.number), cash(ys, 'paid', c.number), cash(ys, 'remaining', c.number), '', ''] : undefined, empty: c.w('هێشتا هیچ ساڵێکی لەسەر نییە', 'No year is due yet') },
                ...(unpriced(debts) ? [{ kind: 'note' as const, text: c.w('* ساڵی نەدراو نرخی بۆ دانەنراوە، بۆیە لە بڕی قەرزدا نییە. نرخەکان لە «نووسینگەکان > نرخەکان» دابنێ.', '* The unpaid years have no price, so they are not in the amounts. Set the prices in Bureaus > Prices.') }] : []),
                { kind: 'table', title: c.w('مێژووی دۆخەکان', 'Status history'), columns: [{ label: c.w('دۆخ', 'Status'), bold: true }, { label: c.w('لە', 'From'), kind: 'ltr' }, { label: c.w('تا', 'Until'), kind: 'ltr' }, { label: c.w('کرێی ساڵانە', 'Yearly fee') }, { label: c.w('ژ. نووسراو', 'Document no.'), kind: 'ltr' }],
                  rows: r.periods.map((p) => [kind(p), ...spanOf(p), feeOf(p, c.w), p.doc_no]), empty: c.w('هەمیشە کارا بووە', 'Always active') },
                { kind: 'sign', labels: [c.w('ژمێریار', 'Accountant'), c.w('خاوەنی نووسینگە', 'Bureau owner')] },
              ],
            };
          },
        },
        {
          key: 'missing-heads', name: l('بێ سەرۆکی پسپۆری', 'Missing Head of Department'), hint: l('ئەو بوارانەی سەرۆکیان نییە', 'Fields that have no head'), needs: ['bureaus.view'],
          filters: [{ key: 'status', label: l('دۆخی نووسینگە', 'Bureau status'), kind: 'lookup', type: 'bureau-statuses' }],
          async build(v) {
            const rows = (await api.get<Page<Bureau>>('/bureaus', { ...BIG, sort: 'keu_id', ...filterParams([['status_id', v.status]]) })).data.filter((b) => b.fields_without_head.length > 0);
            return {
              title: c.w('نووسینگەکانی بێ سەرۆکی پسپۆری', 'Bureaus missing a Head of Department'),
              subtitle: [v.status ? `${c.w('دۆخ', 'Status')}: ${c.label('bureau-statuses', Number(v.status))}` : '', `${c.number(rows.length)} ${c.w('نووسینگە', 'bureaus')} · ${c.number(sum(rows.map((b) => b.fields_without_head.length)))} ${c.w('بوار', 'fields')}`].filter(Boolean).join(' · '),
              fileName: 'missing-head-of-department',
              blocks: [{
                kind: 'table',
                columns: [{ label: '#', kind: 'num', width: '6%' }, { label: c.w('ژمارە', 'No.'), kind: 'ltr', width: '8%' }, { label: c.w('نووسینگە', 'Bureau'), bold: true }, { label: c.w('خاوەن', 'Owner') }, { label: c.w('بوارەکانی بێ سەرۆک', 'Fields without a head') }, { label: c.w('تەلەفۆن', 'Phone'), kind: 'ltr' }],
                rows: rows.map((b, i) => [i + 1, b.keu_id, b.name, b.owner?.full_name ?? b.owner_name, { v: b.fields_without_head.map((f) => c.label('fields', f)).join('، '), tone: 'bad' }, b.phone]),
                empty: c.w('هەموو بوارەکان سەرۆکیان هەیە', 'Every field has a head'),
              }],
            };
          },
        },
      ],
    },
    {
      key: 'projects', name: l('پرۆژەکان', 'Projects'), icon: 'project', reports: [
        {
          key: 'project-list', name: l('لیستی پرۆژەکان و باج', 'Projects and tax'), hint: l('باج، دراو و ماوە', 'Tax, paid and remaining'), needs: ['supervision.view'],
          filters: [
            { key: 'from', label: l('لە بەرواری', 'From'), kind: 'date', def: 'yearStart' },
            { key: 'to', label: l('بۆ', 'To'), kind: 'date', def: 'today' },
            { key: 'kind', label: l('جۆری باج', 'Tax type'), kind: 'select', def: 'all', options: [{ value: 'all', label: l('هەموو', 'All') }, ...TAX_KINDS.map((k) => ({ value: k, label: TAX_NAMES[k] }))] },
            { key: 'status', label: l('دۆخ', 'Status'), kind: 'lookup', type: 'project-statuses' },
            { key: 'bureau', label: l('نووسینگە', 'Bureau'), kind: 'bureau' },
            { key: 'owing', label: l('تەنها ئەوانەی باجیان ماوە', 'Only with tax remaining'), kind: 'check', def: false },
          ],
          async build(v) {
            const found = (await api.get<Page<ProjectRow>>('/projects', { ...BIG, sort: 'start_date', bureau_id: v.bureau || undefined, ...filterParams([['status_id', v.status]]) })).data;
            // A project registered with its payment has no start date: it counts from the day it was added.
            const day = (p: ProjectRow) => p.start_date ?? p.created_at.slice(0, 10);
            const rows = worksOf(found.filter((p) => (!v.from || day(p) >= v.from) && (!v.to || day(p) <= v.to)).sort((a, b) => day(a).localeCompare(day(b))))
              .filter((x) => (!v.kind || v.kind === 'all' || x.tax_kind === v.kind) && (!v.bureau || x.bureau.id === Number(v.bureau)) && (!yes(v.owing) || num(x.remaining) > 0));
            const cur = byCurrency(rows, (p) => p.currency, (p) => num(p.tax));
            return {
              title: c.w('پرۆژەکان و باج', 'Projects and tax'), orientation: 'landscape',
              subtitle: [`${v.from || '…'} → ${v.to || '…'}`, v.kind && v.kind !== 'all' ? taxName(c, v.kind as TaxKind) : '', v.status ? c.label('project-statuses', Number(v.status)) : '', yes(v.owing) ? c.w('باجیان ماوە', 'Tax remaining') : '', `${c.number(new Set(rows.map((x) => x.project.id)).size)} ${c.w('پرۆژە', 'projects')}`].filter(Boolean).join(' · '),
              fileName: 'projects-and-tax',
              blocks: [
                { kind: 'cards', items: cur.flatMap(([k]) => [
                  { label: `${c.w('کۆی باج', 'Total tax')} ${k}`, value: money(c, sum(rows.filter((p) => p.currency === k).map((p) => num(p.tax))), k), ltr: true },
                  { label: `${c.w('دراو', 'Paid')} ${k}`, value: money(c, sum(rows.filter((p) => p.currency === k).map((p) => num(p.paid))), k), ltr: true, tone: 'ok' as const },
                  { label: `${c.w('ماوە', 'Remaining')} ${k}`, value: money(c, sum(rows.filter((p) => p.currency === k).map((p) => num(p.remaining))), k), ltr: true, tone: 'bad' as const },
                ]).slice(0, 4) },
                {
                  kind: 'table',
                  columns: [{ label: '#', kind: 'num', width: '4%' }, { label: c.w('کۆد', 'Code'), kind: 'ltr', width: '8%' }, { label: c.w('جۆری باج', 'Tax type') }, { label: c.w('پرۆژە', 'Project'), bold: true }, { label: c.w('نووسینگە', 'Bureau') }, { label: c.w('خاوەنی پرۆژە', 'Project owner') }, { label: c.w('شوێن', 'Location') }, { label: c.w('بەروار', 'Date'), kind: 'ltr' }, { label: c.w('باج', 'Tax'), kind: 'num' }, { label: c.w('دراو', 'Paid'), kind: 'num' }, { label: c.w('ماوە', 'Remaining'), kind: 'num' }],
                  rows: rows.map((p, i) => [i + 1, p.project.code, taxName(c, p.tax_kind), p.project.name, bureauText(p.bureau), p.project.owner_name, p.project.location, day(p.project), p.tax ? money(c, p.tax, p.currency) : '—', money(c, p.paid, p.currency), num(p.remaining) > 0 ? { v: money(c, p.remaining, p.currency), tone: 'bad' } : '—']),
                  foot: cur.length === 1 ? ['', c.w('کۆ', 'Total'), '', '', '', '', '', '', money(c, cur[0][1].total, cur[0][0]), money(c, sum(rows.map((p) => num(p.paid))), cur[0][0]), money(c, sum(rows.map((p) => num(p.remaining))), cur[0][0])] : undefined,
                  empty: c.w('هیچ پرۆژەیەک نییە', 'No projects'),
                },
              ],
            };
          },
        },
        {
          key: 'project-profile', name: l('ڕاپۆرتی پرۆژە', 'Project report'), hint: l('نووسینگە، ئەندازیار، باج و پارەدان', 'Bureaus, engineers, taxes and payments'), needs: ['supervision.view'],
          filters: [{ key: 'project', label: l('پرۆژە', 'Project'), kind: 'project' }],
          required: ['project'],
          async build(v) {
            const [p, qr] = await Promise.all([api.get<Single<Project>>(`/projects/${v.project}`), api.get<Single<ProjectQr>>(`/projects/${v.project}/qr`)]).then((r) => [r[0].data, r[1].data] as const);
            const now = c.w('ئێستا', 'now');
            // Who worked on it: the bureaus that have a work now, and those that had it before it moved.
            const bureaus = p.works.flatMap((work) => [
              { work, bureau: work.bureau, from: work.started_on, to: null as string | null, note: null as string | null },
              ...work.past_bureaus.map((b) => ({ work, ...b })),
            ]);
            const engineers = (work: { id: number; tax_kind: TaxKind }, bureauId: number) => (work.tax_kind === 'supervision' ? new Set(p.staff.filter((s) => s.work_id === work.id && s.bureau.id === bureauId).map((s) => s.engineer_id)).size : '—');
            const blocks: Block[] = [
              {
                kind: 'project', code: p.code, qr: qr.verify_url, items: [
                  [c.w('ناوی پرۆژە', 'Project name'), { v: p.name, bold: true }], [c.w('خاوەن', 'Owner'), p.owner_name],
                  [c.w('شوێن', 'Location'), p.location], [c.w('جۆر', 'Type'), c.label('project-types', p.type_id)],
                  [c.w('ڕووبەر م²', 'Area m²'), p.size_m2 ? c.number(num(p.size_m2)) : ''], [c.w('دۆخ', 'Status'), c.label('project-statuses', p.status_id)],
                  [c.w('دەستپێک', 'Start'), ltr(p.start_date)], [c.w('کۆتایی', 'End'), ltr(p.end_date)],
                ],
              },
              { kind: 'cards', items: [
                { label: c.w('نووسینگە کاریان تێدا کردووە', 'bureaus worked on it'), value: c.number(p.counts.bureaus) },
                { label: c.w('ئەندازیار کاریان تێدا کردووە', 'engineers worked on it'), value: c.number(p.counts.engineers) },
                { label: c.w('ئەندازیار ئێستا', 'engineers now'), value: c.number(p.counts.engineers_now), tone: 'ok' },
                { label: c.w('ڕۆژ لە تۆمارکردنەوە', 'days since registration'), value: c.number(p.counts.days) },
              ] },
              {
                kind: 'table', title: c.w('نووسینگەکان', 'Bureaus'),
                columns: [{ label: c.w('کار', 'Work'), bold: true }, { label: c.w('نووسینگە', 'Bureau') }, { label: c.w('لە', 'From'), kind: 'ltr' }, { label: c.w('تا', 'To'), kind: 'ltr' }, { label: c.w('ئەندازیار', 'Engineers'), kind: 'ltr' }],
                rows: bureaus.map((b) => [workName(c, b.work.tax_kind), bureauText(b.bureau), b.from, b.to ?? now, engineers(b.work, b.bureau.id)]),
                empty: c.w('هێشتا هیچ نووسینگەیەکی نییە', 'No bureau yet'),
              },
              {
                kind: 'table', title: c.w('باجەکان، هەر یەک بە جیا', 'Taxes, each on its own'),
                columns: [{ label: c.w('باج', 'Tax'), bold: true }, { label: c.w('نووسینگە', 'Bureau') }, { label: c.w('باج', 'Tax'), kind: 'num' }, { label: c.w('دراو', 'Paid'), kind: 'num' }, { label: c.w('ماوە', 'Remaining'), kind: 'num' }],
                rows: p.works.map((x) => [taxName(c, x.tax_kind), bureauText(x.bureau), x.tax ? money(c, x.tax, x.currency) : '—', { v: money(c, x.paid, x.currency), tone: 'ok' }, num(x.remaining) > 0 ? { v: money(c, x.remaining, x.currency), tone: 'bad' } : '—']),
                empty: c.w('هیچ باجێک نییە', 'No taxes'),
              },
              {
                kind: 'table', title: c.w('ئەندازیاران', 'Engineers'),
                columns: [{ label: 'KEU', kind: 'ltr', width: '10%' }, { label: c.w('ناو', 'Name'), bold: true }, { label: c.w('نووسینگە', 'Bureau'), kind: 'ltr' }, { label: c.w('جۆر', 'Type') }, { label: c.w('ڕۆڵ', 'Role') }, { label: c.w('لە', 'From'), kind: 'ltr' }, { label: c.w('تا', 'To'), kind: 'ltr' }],
                rows: p.staff.map((s) => [s.engineer.keu_id, s.engineer.full_name, s.bureau.keu_id, s.member ? c.w('ئەندام', 'Member') : c.w('ستافی سەرپەرشتی', 'Supervision staff'), c.label('project-staff-roles', s.role_id), s.starts_on, s.working ? now : s.ended_on ?? s.ends_on]),
                empty: c.w('هیچ کەسێک نییە', 'Nobody'),
              },
            ];
            if (c.can('payments.bureaus.view')) {
              const pays = (await api.get<Page<Payment>>('/payments', { per_page: 500, ...filterParams([['project_id', String(p.id)]]) })).data.filter((x) => !x.voided);
              blocks.push({
                kind: 'table', title: c.w('پارەدانەکان', 'Payments'),
                columns: [{ label: c.w('وەسڵ', 'Receipt'), kind: 'ltr', width: '12%' }, { label: c.w('بەروار', 'Date'), kind: 'ltr', width: '14%' }, { label: c.w('باج', 'Tax') }, { label: c.w('نووسینگە', 'Bureau') }, { label: c.w('بڕ', 'Amount'), kind: 'num' }],
                rows: pays.map((x) => [x.receipt_no, x.paid_on, typeName(c, x), `${x.payer_no ?? ''} · ${x.payer_name ?? ''}`, money(c, x.amount, x.currency)]),
                empty: c.w('هیچ پارەدانێک نییە', 'No payments'),
              });
            }
            if (p.note) blocks.push({ kind: 'note', text: p.note });
            return { title: c.w('ڕاپۆرتی پرۆژە', 'Project report'), subtitle: `${p.code} · ${p.name}`, fileName: p.code, blocks };
          },
        },
      ],
    },
    {
      key: 'money', name: l('دارایی', 'Money'), icon: 'money', reports: [
        {
          key: 'daily-cash', name: l('ڕاپۆرتی ڕۆژانەی سندووق', 'Daily cash report'), hint: l('داهاتی ڕۆژێک بە پێی جۆر و کارمەند', 'A day by type and staff'),
          needs: [], needsAny: ['payments.engineers.view', 'payments.bureaus.view'],
          filters: [{ key: 'day', label: l('ڕۆژ', 'Day'), kind: 'date', def: 'today' }, payerFilter(c)],
          required: ['day'],
          async build(v) {
            const list = (await api.get<Page<Payment>>('/payments', paymentsQuery(v.day, v.day, v.payer))).data;
            const ok = list.filter((p) => !p.voided);
            const voided = list.filter((p) => p.voided);
            const cur = byCurrency(ok, (p) => p.currency, (p) => num(p.amount));
            const group = (key: (p: Payment) => string) => {
              const m = new Map<string, Payment[]>();
              ok.forEach((p) => m.set(key(p), [...(m.get(key(p)) ?? []), p]));
              return [...m.entries()].flatMap(([k, ps]) => byCurrency(ps, (p) => p.currency, (p) => num(p.amount)).map(([cc, t]) => [k, t.count, money(c, t.total, cc)] as Cell[]));
            };
            return {
              title: c.w('ڕاپۆرتی ڕۆژانەی سندووق', 'Daily cash report'),
              subtitle: `${v.day} · ${payerName(c, v.payer)}`,
              fileName: `daily-cash-${v.day}`,
              blocks: [
                { kind: 'cards', items: [...(cur.length ? cur : [['IQD', { count: 0, total: 0 }] as const]).map(([k, t]) => ({ label: `${c.w('کۆی داهات', 'Total received')} ${k}`, value: money(c, t.total, k), ltr: true, tone: 'ok' as const })), { label: c.w('وەسڵ', 'Receipts'), value: c.number(ok.length) }, { label: c.w('هەڵوەشێنراو', 'Voided'), value: c.number(voided.length), tone: voided.length ? 'bad' as const : undefined }] },
                { kind: 'table', title: c.w('بە پێی جۆر', 'By type'), columns: [{ label: c.w('جۆری پارەدان', 'Payment type'), bold: true }, { label: c.w('وەسڵ', 'Receipts'), kind: 'num' }, { label: c.w('بڕ', 'Amount'), kind: 'num' }], rows: group((p) => typeName(c, p)), empty: c.w('هیچ پارەدانێک نییە', 'No payments') },
                { kind: 'table', title: c.w('بە پێی کارمەند', 'By staff'), columns: [{ label: c.w('تۆمارکەر', 'Recorded by'), bold: true }, { label: c.w('وەسڵ', 'Receipts'), kind: 'num' }, { label: c.w('بڕ', 'Amount'), kind: 'num' }], rows: group((p) => p.created_by_name ?? c.w('نەناسراو', 'Unknown')), empty: c.w('هیچ پارەدانێک نییە', 'No payments') },
                paymentsTable(c, c.w('وەسڵەکان', 'Receipts'), ok, false, true),
                ...(voided.length ? [voidedTable(c, voided)] : []),
                sign([l('ئامادەکار', 'Prepared by'), l('ژمێریار', 'Accountant'), l('بەڕێوەبەر', 'Manager')]),
              ],
            };
          },
        },
        {
          key: 'income-by-type', name: l('داهات بە پێی جۆر', 'Income by type'), hint: l('لە ماوەیەکدا', 'In a period'), needs: [], needsAny: ['payments.engineers.view', 'payments.bureaus.view'],
          filters: [{ key: 'from', label: l('لە', 'From'), kind: 'date', def: 'yearStart' }, { key: 'to', label: l('بۆ', 'To'), kind: 'date', def: 'today' }, payerFilter(c)],
          required: ['from', 'to'],
          build: (v) => groupedIncome(c, v, 'type'),
        },
        {
          key: 'income-by-month', name: l('داهات بە پێی مانگ', 'Income by month'), hint: l('هەر مانگێک بە جیا', 'Month by month'), needs: [], needsAny: ['payments.engineers.view', 'payments.bureaus.view'],
          filters: [{ key: 'from', label: l('لە', 'From'), kind: 'date', def: 'yearStart' }, { key: 'to', label: l('بۆ', 'To'), kind: 'date', def: 'today' }, payerFilter(c)],
          required: ['from', 'to'],
          build: (v) => groupedIncome(c, v, 'month'),
        },
        {
          key: 'payment-list', name: l('لیستی پارەدانەکان', 'Payment list'), hint: l('هەموو وەسڵەکانی ماوەیەک', 'Every receipt in a period'), needs: [], needsAny: ['payments.engineers.view', 'payments.bureaus.view'],
          filters: [
            { key: 'from', label: l('لە', 'From'), kind: 'date', def: 'monthStart' }, { key: 'to', label: l('بۆ', 'To'), kind: 'date', def: 'today' }, payerFilter(c),
            { key: 'type', label: l('جۆری پارەدان', 'Payment type'), kind: 'lookup', type: 'payment-types' },
          ],
          required: ['from', 'to'],
          async build(v) {
            const list = (await api.get<Page<Payment>>('/payments', paymentsQuery(v.from, v.to, v.payer, [['type_id', v.type]]))).data.filter((p) => !p.voided);
            const cur = byCurrency(list, (p) => p.currency, (p) => num(p.amount));
            return {
              title: c.w('لیستی پارەدانەکان', 'Payment list'), orientation: 'landscape',
              subtitle: [`${v.from} → ${v.to}`, payerName(c, v.payer), v.type ? c.label('payment-types', Number(v.type)) : ''].filter(Boolean).join(' · '),
              fileName: `payments-${v.from}_${v.to}`,
              blocks: [
                { kind: 'cards', items: [...cur.map(([k, t]) => ({ label: `${c.w('کۆ', 'Total')} ${k}`, value: money(c, t.total, k), ltr: true, tone: 'ok' as const })), { label: c.w('وەسڵ', 'Receipts'), value: c.number(list.length) }] },
                paymentsTable(c, undefined, list, true, true),
              ],
            };
          },
        },
        {
          key: 'voided', name: l('وەسڵە هەڵوەشێنراوەکان', 'Voided receipts'), hint: l('لەگەڵ هۆکار و کەس', 'With reason and who'), needs: [], needsAny: ['payments.engineers.view', 'payments.bureaus.view'],
          filters: [{ key: 'from', label: l('لە', 'From'), kind: 'date', def: 'yearStart' }, { key: 'to', label: l('بۆ', 'To'), kind: 'date', def: 'today' }, payerFilter(c)],
          required: ['from', 'to'],
          async build(v) {
            const list = (await api.get<Page<Payment>>('/payments', { ...paymentsQuery(v.from, v.to, v.payer), voided: 1 })).data;
            return {
              title: c.w('وەسڵە هەڵوەشێنراوەکان', 'Voided receipts'), orientation: 'landscape',
              subtitle: [`${v.from} → ${v.to}`, payerName(c, v.payer), `${c.number(list.length)} ${c.w('وەسڵ', 'receipts')}`].join(' · '),
              fileName: `voided-${v.from}_${v.to}`,
              blocks: [voidedTable(c, list)],
            };
          },
        },
      ],
    },
  ];

  async function groupedIncome(c: Ctx, v: Values, group: 'type' | 'month'): Promise<ReportDoc> {
    type Row = { type?: number | null; month?: string | null; currency: string; count: number; total: string };
    const payers = v.payer === 'all' ? ['engineer', 'bureau'] : [v.payer];
    const parts = await Promise.all(payers.map((p) => api.get<Single<{ rows: Row[] }>>('/reports/payments', { payer: p, group, from: v.from, to: v.to }).then((r) => r.data.rows)));
    const merged = new Map<string, Row>();
    parts.flat().forEach((r) => {
      const k = `${r[group]}|${r.currency}`;
      const e = merged.get(k);
      merged.set(k, e ? { ...e, count: e.count + r.count, total: String(num(e.total) + num(r.total)) } : r);
    });
    let rows = [...merged.values()];
    rows = group === 'type' ? rows.sort((a, b) => num(b.total) - num(a.total)) : rows.sort((a, b) => String(a.month).localeCompare(String(b.month)) || a.currency.localeCompare(b.currency));
    const cur = byCurrency(rows.flatMap((r) => Array(1).fill(r)), (r: Row) => r.currency, (r: Row) => num(r.total));
    const name = (r: Row) => (group === 'type' ? (r.type ? c.label('payment-types', r.type) : c.w('دیاری نەکراوە', 'Not set')) : String(r.month ?? ''));
    return {
      title: group === 'type' ? c.w('داهات بە پێی جۆر', 'Income by type') : c.w('داهات بە پێی مانگ', 'Income by month'),
      subtitle: `${v.from} → ${v.to} · ${payerName(c, v.payer)}`,
      fileName: `income-by-${group}-${v.from}_${v.to}`,
      blocks: [
        { kind: 'cards', items: cur.map(([k, t]) => ({ label: `${c.w('کۆی داهات', 'Total received')} ${k}`, value: money(c, t.total, k), ltr: true, tone: 'ok' as const })) },
        {
          kind: 'table',
          columns: [{ label: group === 'type' ? c.w('جۆری پارەدان', 'Payment type') : c.w('مانگ', 'Month'), kind: group === 'month' ? 'ltr' : 'text', bold: true }, { label: c.w('دراو', 'Currency') }, { label: c.w('وەسڵ', 'Receipts'), kind: 'num' }, { label: c.w('بڕ', 'Amount'), kind: 'num' }, { label: '%', kind: 'num' }],
          rows: rows.map((r) => [name(r), r.currency, c.number(r.count), money(c, r.total, r.currency), pct(num(r.total), cur.find(([k]) => k === r.currency)?.[1].total ?? 0)]),
          foot: cur.length === 1 ? [c.w('کۆ', 'Total'), cur[0][0], c.number(sum(rows.map((r) => r.count))), money(c, cur[0][1].total, cur[0][0]), '100'] : undefined,
          empty: c.w('هیچ پارەدانێک نییە', 'No payments'),
        },
      ],
    };
  }
}

function paymentsTable(c: Ctx, title: string | undefined, list: Payment[], withPayer: boolean, withPayerAlways = false): Block {
  const cur = byCurrency(list, (p) => p.currency, (p) => num(p.amount));
  const showPayer = withPayer || withPayerAlways;
  return {
    kind: 'table', title,
    columns: [
      { label: c.w('وەسڵ', 'Receipt'), kind: 'ltr', width: '10%' }, { label: c.w('بەروار', 'Date'), kind: 'ltr', width: '11%' },
      ...(showPayer ? [{ label: c.w('پارەدەر', 'Payer'), bold: true }] : []),
      { label: c.w('جۆر', 'Type') }, { label: c.w('بۆ', 'For') }, { label: c.w('بڕ', 'Amount'), kind: 'num' as const },
      ...(withPayer ? [{ label: c.w('تۆمارکەر', 'Recorded by') }] : []),
    ],
    rows: list.map((p) => [
      p.receipt_no, p.paid_on, ...(showPayer ? [`${p.payer_no ?? ''} · ${p.payer_name ?? ''}`] : []), typeName(c, p), forWhat(p), money(c, p.amount, p.currency),
      ...(withPayer ? [p.created_by_name ?? ''] : []),
    ]),
    foot: cur.length === 1 && list.length > 1 ? ['', '', ...(showPayer ? [''] : []), c.w('کۆ', 'Total'), '', money(c, cur[0][1].total, cur[0][0]), ...(withPayer ? [''] : [])] : undefined,
    empty: c.w('هیچ پارەدانێک نییە', 'No payments'),
  };
}

function voidedTable(c: Ctx, list: Payment[]): Block {
  return {
    kind: 'table', title: c.w('هەڵوەشێنراوەکان', 'Voided'),
    columns: [{ label: c.w('وەسڵ', 'Receipt'), kind: 'ltr', width: '10%' }, { label: c.w('بەروار', 'Date'), kind: 'ltr', width: '10%' }, { label: c.w('پارەدەر', 'Payer') }, { label: c.w('بڕ', 'Amount'), kind: 'num' }, { label: c.w('هۆکار', 'Reason') }, { label: c.w('هەڵوەشێنەر', 'Voided by') }],
    rows: list.map((p) => [p.receipt_no, p.paid_on, `${p.payer_no ?? ''} · ${p.payer_name ?? ''}`, { v: money(c, p.amount, p.currency), tone: 'mute' }, { v: p.void_reason, tone: 'bad' }, `${p.voided_by_name ?? ''} ${p.voided_at?.slice(0, 10) ?? ''}`.trim()]),
    empty: c.w('هیچ وەسڵێک هەڵنەوەشێنراوەتەوە', 'Nothing voided'),
  };
}

export const todayYmd = today;
