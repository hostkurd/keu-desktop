import { useState } from 'react';
import { calculateTax, ratesOf, useAreaTaxTables, type AreaRates, type TaxKind } from '../../lib/areaTax';
import { useI18n } from '../../lib/i18n';
import { Button, Chip, Segmented, Spinner } from '../../ui/controls';
import { Icon } from '../../ui/Icon';
import { Dialog } from '../../ui/popups';
import { formatAmount } from '../payments/amount';
import { useTaxText } from './taxText';

const digits = (v: string) => v.replace(/[^\d.]/g, '');

export function TaxKindChip({ kind }: { kind: TaxKind }) {
  const w = useTaxText();
  return <Chip tone={kind === 'design' ? 'info' : kind === 'checking' ? 'head' : 'mute'}>{w(kind)}</Chip>;
}

/** The area, large, on its own line: the one number the tax comes from. */
export function AreaInput({ value, onValue, readOnly, error, autoFocus, id }: { value: string; onValue?: (v: string) => void; readOnly?: boolean; error?: string; autoFocus?: boolean; id?: string }) {
  const w = useTaxText();
  return (
    <div className="col span-2" style={{ gap: 4 }}>
      <div className={`tx-area ${error ? 'invalid' : ''}`}>
        <Icon name="fit" size={20} />
        <span className="col grow" style={{ gap: 1 }}><b>{w('area')}</b><span className="small muted">{w('areaHint')}</span></span>
        <span className="tx-m2">
          <input id={id} dir="ltr" inputMode="decimal" autoFocus={autoFocus} aria-label={w('area')} aria-invalid={!!error} readOnly={readOnly} maxLength={16}
            value={formatAmount(value)} onChange={(e) => onValue?.(digits(formatAmount(e.target.value)))} />
          <span>{w('sqm')}</span>
        </span>
      </div>
      {error && <span className="small c-red">{error}</span>}
    </div>
  );
}

/** The Excel table: how much of the area falls in each range, and what it costs. `short`: only the ranges used. */
export function TaxBreakdown({ area, rates, short }: { area: number; rates: AreaRates; short?: boolean }) {
  const w = useTaxText();
  const { number } = useI18n();
  const sum = calculateTax(area, rates);
  return (
    <table className="tx-table tx-break">
      <thead><tr><th>{w('range')}</th><th className="num">{w('inRange')}</th><th className="num">{w('per')}</th><th className="num">{w('amount')}</th></tr></thead>
      <tbody>
        {sum.lines.filter((l) => !short || l.area > 0).map((l) => (
          <tr key={l.from} className={l.area ? '' : 'zero'}>
            <td>{l.to === null ? <>{w('over')} <span className="ltr">{number(l.from)}</span></> : <span className="ltr">{number(l.from + 1)} – {number(l.to)}</span>}</td>
            <td className="num">{l.area ? number(l.area) : '–'}</td>
            <td className="num">{number(l.price)}</td>
            <td className="num"><b>{l.area ? number(l.amount) : '–'}</b></td>
          </tr>
        ))}
      </tbody>
      <tfoot>
        <tr><td>{w('total')}</td><td className="num">{number(area)}</td><td /><td className="num">{number(sum.total)}</td></tr>
        <tr className="taxrow"><td colSpan={3}>{w('due')} · <span className="ltr">{number(rates.tax_pct)}%</span> {w('ofPrice')}</td><td className="num">{number(sum.tax)}</td></tr>
      </tfoot>
    </table>
  );
}

/** A quick answer to "how much is the tax of this area?"; saves nothing. */
export function CalculatorDialog({ onClose, onNew }: { onClose: () => void; onNew?: (kind: TaxKind, area: string) => void }) {
  const w = useTaxText();
  const { t } = useI18n();
  const tables = useAreaTaxTables();
  const [area, setArea] = useState('');
  const [kind, setKind] = useState<TaxKind>('design');
  const rates = ratesOf(tables.data, kind);
  return (
    <Dialog title={w('calculator')} subtitle={w('calculatorHint')} icon="chart" iconTone="green" width={680} onClose={onClose}
      footer={<>{onNew && <Button icon="plus" disabled={!Number(area)} onClick={() => onNew(kind, area)}>{w('newRecord')}</Button>}<span className="grow" /><Button variant="primary" onClick={onClose}>{t('close')}</Button></>}>
      <div className="col" style={{ gap: 14 }}>
        <Segmented value={kind} onValue={setKind} label={w('kind')} options={[{ value: 'design', label: w('design') }, { value: 'checking', label: w('checking') }]} />
        <AreaInput autoFocus value={area} onValue={setArea} />
        {rates ? <div className="tx-frame"><TaxBreakdown area={Number(area) || 0} rates={rates} /></div> : <Spinner />}
      </div>
    </Dialog>
  );
}
