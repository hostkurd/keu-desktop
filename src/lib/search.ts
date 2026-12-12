/**
 * The engineer search box rules, shared by the Engineers list and the
 * engineer pickers. The server does the matching (GET /engineers?q=&in=);
 * this only picks where to look and spots an exact KEU number.
 */
export type SearchScope = 'all' | 'keu' | 'name' | 'phone' | 'id';
export const SEARCH_SCOPES: SearchScope[] = ['all', 'keu', 'name', 'phone', 'id'];

const DIGITS: Record<string, string> = {
  '٠': '0', '١': '1', '٢': '2', '٣': '3', '٤': '4', '٥': '5', '٦': '6', '٧': '7', '٨': '8', '٩': '9',
  '۰': '0', '۱': '1', '۲': '2', '۳': '3', '۴': '4', '۵': '5', '۶': '6', '۷': '7', '۸': '8', '۹': '9',
};
export const latinDigits = (s: string) => s.replace(/[٠-٩۰-۹]/g, (d) => DIGITS[d] ?? d);

/** The query parameters for a search: "07…" looks in phones only, "#1011" in KEU numbers only (server side). */
export function searchParams(q: string, scope: SearchScope): { q?: string; in?: SearchScope } {
  const text = q.trim();
  if (!text) return {};
  const digits = latinDigits(text).replace(/\s+/g, '');
  if (scope === 'all' && /^07\d{2,}$/.test(digits)) return { q: text, in: 'phone' };
  return { q: text, in: scope === 'all' ? undefined : scope };
}

/** The KEU number the text asks for exactly ("1011" or "#1011"), or null. */
export function exactKeu(q: string, scope: SearchScope): number | null {
  if (scope !== 'all' && scope !== 'keu') return null;
  const digits = latinDigits(q.trim()).replace(/^#\s*/, '').replace(/\s+/g, '');
  if (!/^[1-9]\d{0,8}$/.test(digits)) return null;
  return Number(digits);
}

/** Letters that count as the same when highlighting (one character each, so positions stay put). */
const FOLD: Record<string, string> = { 'ك': 'ک', 'ي': 'ی', 'ى': 'ی', 'ة': 'ە', 'ه': 'ە' };
export const fold = (s: string) => latinDigits(s).replace(/[كيىةه]/g, (c) => FOLD[c] ?? c).toLowerCase();

/** Where the search words appear in a text: [start, end) ranges, merged. */
export function matchRanges(text: string, q: string): [number, number][] {
  const t = q.trim();
  if (!t || t.startsWith('#') || /^\d+\s*[-–]\s*\d+$/.test(latinDigits(t))) return [];
  const hay = fold(text);
  const words = fold(t).split(/\s+/).filter((w) => w.length > 0);
  const found: [number, number][] = [];
  for (const w of words) {
    let i = hay.indexOf(w);
    while (i >= 0 && w.length > 0) {
      found.push([i, i + w.length]);
      i = hay.indexOf(w, i + w.length);
    }
  }
  found.sort((a, b) => a[0] - b[0]);
  const merged: [number, number][] = [];
  for (const r of found) {
    const last = merged[merged.length - 1];
    if (last && r[0] <= last[1]) last[1] = Math.max(last[1], r[1]);
    else merged.push([...r]);
  }
  return merged;
}
