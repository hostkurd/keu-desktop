import { useQuery } from '@tanstack/react-query';
import { api, type Single } from './api';

/** One cell of the yearly subscription price table. field_count 4 means four fields or more. */
export type SubscriptionPrice = { bureau_type_id: number; field_count: number; yearly_amount: string; currency: 'IQD' | 'USD' };

export const MAX_FIELDS = 4;

/** The price table (bureau type × number of fields). Small; loaded when a screen needs it. */
export function usePrices() {
  return useQuery({
    queryKey: ['subscription-prices'],
    queryFn: () => api.get<Single<SubscriptionPrice[]>>('/subscription-prices').then((r) => r.data),
    staleTime: 5 * 60_000,
  });
}

/** The yearly price of a bureau of this type with this many fields, or null when the table has none. */
export function priceFor(prices: SubscriptionPrice[] | undefined, typeId: number | null | undefined, fieldCount: number): SubscriptionPrice | null {
  if (!prices || !typeId || fieldCount < 1) return null;
  const count = Math.min(fieldCount, MAX_FIELDS);
  return prices.find((p) => p.bureau_type_id === typeId && p.field_count === count) ?? null;
}
