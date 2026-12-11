import { useQuery } from '@tanstack/react-query';
import { api, type Single } from './api';
import { useI18n } from './i18n';
import type { LookupEntry, LookupType, Lookups } from './types';

/** Every lookup list, loaded once after sign-in and kept for the session. */
export function useLookups() {
  const { name } = useI18n();
  const query = useQuery({
    queryKey: ['lookups'],
    queryFn: () => api.get<Single<Lookups>>('/lookups').then((r) => r.data),
    staleTime: 30 * 60 * 1000,
  });

  const list = (type: LookupType): LookupEntry[] => query.data?.[type] ?? [];

  return {
    ready: query.isSuccess,
    list,
    /** The name of entry `id` in list `type`, or '' when not set. */
    label: (type: LookupType, id: number | null | undefined): string => {
      if (id === null || id === undefined) return '';
      return name(list(type).find((e) => e.id === id)) || `#${id}`;
    },
    /** Options for a Select: value is the id as a string. */
    options: (type: LookupType, filter?: (e: LookupEntry) => boolean) =>
      list(type).filter(filter ?? (() => true)).map((e) => ({ value: String(e.id), label: name(e) })),
  };
}
