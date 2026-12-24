import { useI18n } from '../../lib/i18n';
import { useLookups } from '../../lib/lookups';
import type { Payment } from '../../lib/types';

/** Dates as the union writes them: YYYY-MM-DD, in local time. */
export function ymd(d: Date): string {
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

export const today = () => ymd(new Date());

const parse = (s: string) => new Date(s + 'T00:00:00');

export type PeriodKind = 'day' | 'week' | 'month' | 'year' | 'range';
export type Period = { kind: PeriodKind; from: string; to: string };

/** The period of `kind` that holds the day `at`. Weeks start on Saturday, as in Iraq. */
export function periodAt(kind: Exclude<PeriodKind, 'range'>, at: string = today()): Period {
  const d = parse(at);
  if (kind === 'day') return { kind, from: at, to: at };
  if (kind === 'week') {
    const back = (d.getDay() + 1) % 7; // Saturday = 0
    const from = new Date(d); from.setDate(d.getDate() - back);
    const to = new Date(from); to.setDate(from.getDate() + 6);
    return { kind, from: ymd(from), to: ymd(to) };
  }
  if (kind === 'month') return { kind, from: ymd(new Date(d.getFullYear(), d.getMonth(), 1)), to: ymd(new Date(d.getFullYear(), d.getMonth() + 1, 0)) };
  return { kind, from: `${d.getFullYear()}-01-01`, to: `${d.getFullYear()}-12-31` };
}

/** The period before (-1) or after (+1) this one, of the same length. */
export function shiftPeriod(p: Period, step: -1 | 1): Period {
  if (p.kind === 'range') {
    const days = Math.round((parse(p.to).getTime() - parse(p.from).getTime()) / 86400000) + 1;
    const from = parse(p.from); from.setDate(from.getDate() + step * days);
    const to = parse(p.to); to.setDate(to.getDate() + step * days);
    return { kind: 'range', from: ymd(from), to: ymd(to) };
  }
  const d = parse(p.from);
  if (p.kind === 'day') d.setDate(d.getDate() + step);
  if (p.kind === 'week') d.setDate(d.getDate() + step * 7);
  if (p.kind === 'month') d.setMonth(d.getMonth() + step);
  if (p.kind === 'year') d.setFullYear(d.getFullYear() + step);
  return periodAt(p.kind, ymd(d));
}

/** Amounts with their currency; currencies are never added together. */
export function useMoney() {
  const { number } = useI18n();
  return (v: string | number | null | undefined, currency?: string) => (v === null || v === undefined ? '—' : `${number(Number(v))}${currency ? ' ' + currency : ''}`);
}

/** What a payment was for, next to its type: year, installment or project. */
export function usePaymentDetail() {
  const { t } = useI18n();
  return (p: Payment): string => {
    if (p.project_name) return `${p.project_code} · ${p.project_name}`;
    const parts: string[] = [];
    if (p.years && p.years.length > 1) parts.push(p.years.join(', '));
    else if (p.for_year) parts.push(String(p.for_year));
    if (p.installment_no) parts.push(`${t('payInst')} ${p.installment_no}`);
    return parts.join(' · ');
  };
}

/** The payment type's name in the current language. */
export function usePaymentType() {
  const lookups = useLookups();
  return (p: { type_id: number }) => lookups.label('payment-types', p.type_id);
}

/** The time a payment was recorded (HH:MM), from created_at. */
export const timeOf = (p: Payment) => (p.created_at ? p.created_at.slice(11, 16) : '');
