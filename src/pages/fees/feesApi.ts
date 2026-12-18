import { useQuery } from '@tanstack/react-query';
import { api, type Single } from '../../lib/api';

export type FeeYear = {
  year: number;
  rank_id: number | null;
  fee: string | null;
  state: 'paid' | 'old' | 'unpaid' | 'upcoming' | 'not_member' | 'part' | 'joined' | 'exempt' | 'unrecorded';
  /** The newest payment; `amount` is the total paid for the year, `payments` how many paid it. */
  payment: { payment_id: number; receipt_no: string | null; paid_on: string; amount: string; payments?: number } | null;
  /** Paid in part: paid so far and what is left (round C). */
  paid?: string;
  left?: string;
  old_receipt_no: string | null;
  note?: string | null;
};
export type EngineerFeesData = {
  engineer_id: number;
  rank_id: number | null;
  rank_since: string | null;
  joined_on: string | null;
  start_year: number;
  years: FeeYear[];
  unpaid_years: number[];
  owed: string;
  missing_fee: boolean;
  /** Matches the exemption rule: public sector, not in a bureau, owes 5 or more years. */
  exempt_suggested?: boolean;
  history: { id: number; from_rank_id: number | null; to_rank_id: number; changed_on: string; note: string | null; payment: { id: number; receipt_no: string | null; amount: string; paid_on: string; voided: boolean } | null }[];
};
/** An engineer's years, shared by the fees dialog, Promote and New payment. */
export function useEngineerFees(id: number | null | undefined) {
  return useQuery({
    queryKey: ['engineer', id, 'fees'],
    queryFn: () => api.get<Single<EngineerFeesData>>(`/engineers/${id}/fees`).then((r) => r.data),
    enabled: !!id,
  });
}
