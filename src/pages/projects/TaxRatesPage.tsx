import { useEffect, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { api } from '../../lib/api';
import { calculateTax, ratesOf, useAreaTaxTables, type AreaTaxTable, type TaxBand } from '../../lib/areaTax';
import { useI18n } from '../../lib/i18n';
import { Segmented, Spinner } from '../../ui/controls';
import { Icon } from '../../ui/Icon';
import { LoadFailed } from '../../ui/connection';
import { formatAmount } from '../payments/amount';
import { useSaver } from '../settingsSave';
import { useTaxText } from './taxText';

const EXAMPLE = 4500;
const digits = (v: string) => v.replace(/[^\d.]/g, '');

/** What is typed, as text, so a half-typed number is not changed. */
type Draft = { bands: { to: string; price: string }[]; designPct: string; share: string; checkingPct: string };

const text = (v: number | null | undefined) => (v === null || v === undefined ? '' : String(v));
function toDraft(tables: AreaTaxTable[]): Draft {
  const design = tables.find((x) => x.tax_kind === 'design');
  const checking = tables.find((x) => x.tax_kind === 'checking');
  return {
    bands: (design?.bands ?? []).map((b) => ({ to: text(b.to), price: text(b.price) })),
    designPct: text(design?.tax_pct), share: text(checking?.share_pct), checkingPct: text(checking?.tax_pct),
  };
}
const toBands = (d: Draft): TaxBand[] => d.bands.map((b, i) => ({ to: i === d.bands.length - 1 ? null : Number(b.to), price: Number(b.price) }));

/** Settings › General settings › Tax rates: the price per m² of the Design and Design checking tax (Super Admin only; Khalat, 2026-12-24). */
export function TaxRatesPage() {
  const w = useTaxText();
  const { number } = useI18n();
  const queryClient = useQueryClient();
  const tables = useAreaTaxTables();
  const [kind, setKind] = useState<'design' | 'checking'>('design');
  const [saved, setSaved] = useState<Draft | null>(null);
  const [d, setD] = useState<Draft | null>(null);
  useEffect(() => {
    if (!tables.data) return;
    const next = toDraft(tables.data);
    setSaved(next);
    setD(next);
  }, [tables.data]);

  const badTo = (i: number) => !!d && i < d.bands.length - 1 && !(Number(d.bands[i].to) > (i === 0 ? 0 : Number(d.bands[i - 1].to)));
  const badPct = (v: string) => v === '' || !(Number(v) >= 0 && Number(v) <= 100);
  const valid = !!d && !d.bands.some((b, i) => badTo(i) || b.price === '' || Number.isNaN(Number(b.price))) && ![d.designPct, d.share, d.checkingPct].some(badPct);
  const same = (pick: (x: Draft) => unknown) => !d || !saved || JSON.stringify(pick(d)) === JSON.stringify(pick(saved));
  const designSame = same((x) => [x.bands, x.designPct]);
  const checkingSame = same((x) => [x.share, x.checkingPct]);
  useSaver(d && {
    dirty: !designSame || !checkingSame,
    valid,
    undo: () => setD(saved),
    save: async () => {
      if (!designSame) await api.put('/area-tax-rates/design', { bands: toBands(d), tax_pct: Number(d.designPct) });
      if (!checkingSame) await api.put('/area-tax-rates/checking', { share_pct: Number(d.share), tax_pct: Number(d.checkingPct) });
      await queryClient.invalidateQueries({ queryKey: ['area-tax-rates'] });
    },
  });

  if (tables.error && !tables.data) return <LoadFailed error={tables.error} onRetry={() => void tables.refetch()} />;
  if (!d) return <Spinner />;
  const locked = kind === 'checking';
  const rates = valid ? ratesOf([
    { tax_kind: 'design', bands: toBands(d), share_pct: null, tax_pct: Number(d.designPct) },
    { tax_kind: 'checking', bands: null, share_pct: Number(d.share), tax_pct: Number(d.checkingPct) },
  ], kind) : null;
  const example = rates && calculateTax(EXAMPLE, rates);
  const setBand = (i: number, change: Partial<Draft['bands'][number]>) => setD({ ...d, bands: d.bands.map((b, n) => (n === i ? { ...b, ...change } : b)) });
  const cell = (value: string, onValue: (v: string) => void, label: string, bad = false) => (
    <span className={`price-cell ${bad ? 'bad' : ''}`}><input dir="ltr" inputMode="decimal" aria-label={label} aria-invalid={bad} value={formatAmount(value)} onChange={(e) => onValue(digits(formatAmount(e.target.value)))} /></span>
  );
  const percent = (value: string, onValue: (v: string) => void, label: string) => (
    <label><span>{label}</span><span className={`price-cell ${badPct(value) ? 'bad' : ''}`}><input dir="ltr" inputMode="decimal" value={value} onChange={(e) => onValue(digits(e.target.value))} /><span className="cur">%</span></span></label>
  );
  return (
    <div className="col" style={{ gap: 14, maxWidth: 780, overflow: 'auto', minHeight: 0, paddingBottom: 4 }}>
      <Segmented value={kind} onValue={setKind} label={w('kind')} options={[{ value: 'design', label: w('design') }, { value: 'checking', label: w('checking') }]} />
      <div className="tx-pcts">
        {locked && percent(d.share, (share) => setD({ ...d, share }), w('share'))}
        {locked ? percent(d.checkingPct, (checkingPct) => setD({ ...d, checkingPct }), w('pct')) : percent(d.designPct, (designPct) => setD({ ...d, designPct }), w('pct'))}
      </div>
      <div className="tx-frame">
        <table className="tx-table tx-rates">
          <thead><tr><th style={{ width: 44 }}>#</th><th>{w('from')}</th><th>{w('to')}</th><th>{w('per')}</th></tr></thead>
          <tbody>
            {d.bands.map((b, i) => {
              const last = i === d.bands.length - 1;
              return (
                <tr key={i}>
                  <td className="muted">{i + 1}</td>
                  <td><span className="ltr">{number(i === 0 ? 1 : (Number(d.bands[i - 1].to) || 0) + 1)}</span></td>
                  <td>{last ? <span className="muted">{w('noLimit')}</span> : locked ? <span className="ltr">{number(Number(b.to))}</span> : cell(b.to, (to) => setBand(i, { to }), `${w('to')} ${i + 1}`, badTo(i))}</td>
                  <td>{locked ? <b className="ltr">{rates ? number(rates.bands[i].price) : '—'}</b> : cell(b.price, (price) => setBand(i, { price }), `${w('per')} ${i + 1}`, b.price === '')}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      {example && (
        <div className="tx-example">
          <b>{w('example')}</b><span className="ltr">{number(EXAMPLE)} m²</span>
          <span>{w('price')}: <b className="ltr">{number(example.total)} IQD</b></span><span>{w('due')}: <b className="ltr">{number(example.tax)} IQD</b></span>
        </div>
      )}
      <div className="note-box"><Icon name="info" size={15} /><span>{locked ? `${w('follows')} ` : ''}{w('keeps')}</span></div>
    </div>
  );
}
