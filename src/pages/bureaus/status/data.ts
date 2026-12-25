import { useQuery, type QueryClient } from '@tanstack/react-query';
import { api, type Query } from '../../../lib/api';
import { useLookups } from '../../../lib/lookups';
import type { BureauKind } from '../../../lib/types';

/** Bureau statuses and their fee rules (Khalat, 2026-12-24), and the yearly fee year by year, as the server counts it. */
export type Kind = BureauKind;
export const KINDS: Kind[] = ['active', 'hold', 'frozen', 'suspended', 'closed'];

/** One status period of a bureau. `years`: the years with no fee (hold). `last_year`: the last year counted (closed). `counted_from` and `end_…`: closed and opened again. Dates typed in the old app can be missing. */
export type Period = {
  id: number; kind: Exclude<Kind, 'active'>; starts_on: string | null; ends_on: string | null; ended_on: string | null;
  years: number[]; last_year: number | null; doc_no: string | null; reason: string | null; created_by_name: string | null;
  counted_from?: number | null; end_doc_no?: string | null; end_reason?: string | null; ended_by_name?: string | null;
};
export type YearState = 'paid' | 'partly_paid' | 'unpaid' | 'hold' | 'none';
/** `due` and `remaining` are null when the price list has no price for the bureau. */
export type LedgerYear = { year: number; state: YearState; due: number | null; paid: number; remaining: number | null; currency: string; receipt_no: string | null; paid_on: string | null };
export type LedgerRow = {
  bureau: { id: number; keu_id: number; name: string; owner: string | null; phone: string | null; type_id: number | null; status_id: number | null; branch_id: number | null; fields: number; registered: string | null };
  /** The status now; null for a status staff added in Lists. */
  kind: Kind | null;
  /** The yearly price of the bureau in the price list. */
  price: number | null; currency: string;
  years: LedgerYear[]; hold_years: number[]; current: Period | null; periods: Period[];
};
export type LedgerMeta = { this_year: number; first_year: number; oldest_year: number };

type Money = string | null;
type Raw = Omit<LedgerRow, 'price' | 'years'> & { price: Money; years: (Omit<LedgerYear, 'due' | 'paid' | 'remaining'> & { due: Money; paid: string; remaining: Money })[] };
const amount = (v: Money) => (v === null ? null : Number(v));
const clean = (r: Raw): LedgerRow => ({ ...r, price: amount(r.price), years: r.years.map((y) => ({ ...y, due: amount(y.due), paid: Number(y.paid), remaining: amount(y.remaining) })) });

/** Every bureau with its years. Without `from`: from the first year with a fee. */
export const fetchLedger = (query: Query = {}) =>
  api.get<{ data: Raw[]; meta: LedgerMeta }>('/bureau-subscriptions/ledger', query).then((r) => ({ rows: r.data.map(clean), meta: r.meta }));
export const fetchAccount = (id: number) =>
  api.get<{ data: Raw; meta: { this_year: number; hold_ahead: number } }>(`/bureaus/${id}/ledger`).then((r) => ({ row: clean(r.data), thisYear: r.meta.this_year, holdAhead: r.meta.hold_ahead }));

/** One bureau's years and status history. */
export const useAccount = (id: number | null | undefined) =>
  useQuery({ queryKey: ['bureau', id, 'ledger'], queryFn: () => fetchAccount(id!), enabled: !!id });

/** The years the renewals report can show: oldest is the first renewal saved, first the first year with a fee. */
export function useLedgerYears(enabled: boolean): LedgerMeta {
  const now = new Date().getFullYear();
  const meta = useQuery({ queryKey: ['ledger', 'years'], queryFn: () => fetchLedger({ rows: 0 }).then((r) => r.meta), staleTime: 60 * 60_000, enabled }).data;
  return meta ?? { this_year: now, first_year: now - 4, oldest_year: now - 4 };
}

/** What a changed status can change on the screen. */
export const refreshStatus = (qc: QueryClient, id: number) => Promise.all([['bureau', id], ['bureaus'], ['dashboard'], ['renewal-calls'], ['ledger']].map((queryKey) => qc.invalidateQueries({ queryKey })));

/** Which entry of the bureau statuses list is Active, On hold, Frozen, Suspended and Closed. */
export function useStatusKinds() {
  const lookups = useLookups();
  const list = lookups.list('bureau-statuses');
  return {
    kindOf: (id: number | null | undefined): Kind | null => list.find((e) => e.id === id)?.kind ?? null,
    idOf: (kind: Kind): number | undefined => list.find((e) => e.kind === kind)?.id,
    /** Statuses the bureau form may choose: Active and those staff added. The others go through "Change status". */
    free: (id: number | null | undefined) => { const e = list.find((x) => x.id === id); return !e?.kind || e.kind === 'active'; },
    custom: list.some((e) => !e.kind),
    label: (kind: Kind) => lookups.label('bureau-statuses', list.find((e) => e.kind === kind)?.id),
  };
}

type W = (ku: string, en: string) => string;
/** What a period covers, for people: the years of a hold, the dates of the others. */
export const spanOf = (p: Period): [string, string] =>
  (p.kind === 'hold' && p.years.length ? [String(p.years[0]), String(p.years[p.years.length - 1])] : [p.starts_on ?? '—', p.ended_on ?? p.ends_on ?? '—']);
/** What a period does to the yearly fee. */
export const feeOf = (p: Period, w: W): string =>
  (p.kind === 'hold' ? w(`لێخۆشبوو: ${p.years.join('، ')}`, `No fee: ${p.years.join(', ')}`)
    : p.kind !== 'closed' ? w('ئەژمار دەکرێت', 'Counted')
    : p.counted_from ? (p.last_year ? w(`تا ${p.last_year} ئەژمار دەکرێت، و دووبارە لە ساڵی ${p.counted_from}`, `Counted up to ${p.last_year}, and again from ${p.counted_from}`) : w(`لە ساڵی ${p.counted_from} دووبارە ئەژمار دەکرێت`, `Counted again from ${p.counted_from}`))
    : p.last_year ? w(`تا ${p.last_year} ئەژمار دەکرێت`, `Counted up to ${p.last_year}`) : w('ئیتر ئەژمار ناکرێت', 'No longer counted'));
/** The last year of the hold that covers `year`, without a gap. */
export const holdEnd = (years: number[], year: number) => { let y = year; while (years.includes(y + 1)) y++; return y; };

export const owes = (y: LedgerYear) => y.state === 'unpaid' || y.state === 'partly_paid';
export const sum = (xs: number[]) => xs.reduce((a, b) => a + b, 0);
/** Totals per currency, never added across currencies: "1,250,000 IQD" or "1,250,000 IQD + 300 USD".
 *  Owed years without a price are marked: "1,250,000 IQD *", or "—" when there is no amount at all. */
export function cash(years: LedgerYear[], what: 'due' | 'paid' | 'remaining', number: (n: number) => string): string {
  const totals = new Map<string, number>();
  for (const y of years) if (y[what]) totals.set(y.currency, (totals.get(y.currency) ?? 0) + y[what]);
  const text = [...totals].sort(([a], [b]) => a.localeCompare(b)).map(([cur, n]) => `${number(n)} ${cur}`).join(' + ');
  if (what !== 'paid' && unpriced(years)) return text ? `${text} *` : '—';
  return text || `${number(0)} ${years[0]?.currency ?? 'IQD'}`;
}
/** Years owed whose price is not known, because the price list has none for the bureau. */
export const unpriced = (years: LedgerYear[]) => years.filter((y) => owes(y) && y.remaining === null).length;
