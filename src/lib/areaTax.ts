import { useQuery } from '@tanstack/react-query';
import { api, type Single } from './api';

/**
 * Bureau taxes calculated from a project's area, as in Khalat's Excel file.
 * The area is split over the bands of the price table (the first 500 m² at the
 * first price, the next 500 at the second, ...); the tax is a share of that
 * total price. The API does the same calculation when it saves (AreaTax.php);
 * this one shows it while typing.
 */
export type TaxKind = 'design' | 'checking' | 'supervision';
export const TAX_KINDS: TaxKind[] = ['design', 'checking', 'supervision'];

/** `to`: the last m² of the band, null = no limit. `price`: one m² in IQD. */
export type TaxBand = { to: number | null; price: number };
export type AreaRates = { bands: TaxBand[]; tax_pct: number };
/** A price table as saved: Design checking has no bands, it costs share_pct of the Design price. */
export type AreaTaxTable = { tax_kind: TaxKind; bands: TaxBand[] | null; share_pct: number | null; tax_pct: number };

export function useAreaTaxTables() {
  return useQuery({
    queryKey: ['area-tax-rates'],
    queryFn: () => api.get<Single<AreaTaxTable[]>>('/area-tax-rates').then((r) => r.data),
    staleTime: 5 * 60_000,
  });
}

/** The prices to calculate a tax with, or null when it is not calculated from the area (Supervision, for now). */
export function ratesOf(tables: AreaTaxTable[] | undefined, kind: TaxKind): AreaRates | null {
  const table = tables?.find((x) => x.tax_kind === kind);
  if (!table) return null;
  const bands = table.bands ?? (tables?.find((x) => x.tax_kind === 'design')?.bands ?? []).map((b) => ({ ...b, price: (b.price * (table.share_pct ?? 0)) / 100 }));
  return { bands, tax_pct: table.tax_pct };
}

const cents = (v: number) => Math.round((v + Number.EPSILON) * 100) / 100;

export type TaxLine = { from: number; to: number | null; area: number; price: number; amount: number };
export function calculateTax(area: number, rates: AreaRates): { lines: TaxLine[]; total: number; tax: number } {
  let low = 0;
  const lines = rates.bands.map((b) => {
    const part = Math.max(0, Math.min(area, b.to ?? Infinity) - low);
    const line = { from: low, to: b.to, area: part, price: b.price, amount: part * b.price };
    low = b.to ?? low;
    return line;
  });
  const total = lines.reduce((sum, l) => sum + l.amount, 0);
  return { lines, total: cents(total), tax: cents((total * rates.tax_pct) / 100) };
}
