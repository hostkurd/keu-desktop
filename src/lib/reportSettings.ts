import { useQuery, useQueryClient } from '@tanstack/react-query';
import { api, type Single } from './api';

/** Report settings shared by every computer (GET /report-settings): the footer of every report page. */
export type ReportSettings = { footer_ku: string | null; footer_en: string | null; footer_title: boolean; footer_page: boolean };

export const REPORT_SETTINGS_DEFAULT: ReportSettings = { footer_ku: null, footer_en: null, footer_title: true, footer_page: true };
const KEY = ['report-settings'];

export function useReportSettings() {
  return useQuery({
    queryKey: KEY,
    queryFn: () => api.get<Single<ReportSettings>>('/report-settings').then((r) => r.data),
    staleTime: 5 * 60_000,
  });
}

export function useSaveReportSettings() {
  const queryClient = useQueryClient();
  return async (changes: Partial<ReportSettings>) => {
    const saved = (await api.put<Single<ReportSettings>>('/report-settings', changes)).data;
    queryClient.setQueryData(KEY, saved);
    return saved;
  };
}

/** The footer lines in the report's language; English falls back to Kurdish. */
export function footerLines(s: ReportSettings, lang: 'ku' | 'en'): string[] {
  const text = lang === 'en' ? (s.footer_en || s.footer_ku) : (s.footer_ku || s.footer_en);
  return text ? text.split('\n') : [];
}
