import { useState } from 'react';
import { calculateTax, ratesOf, TAX_KINDS, useAreaTaxTables, type AreaRates, type TaxKind } from '../../lib/areaTax';
import { useI18n } from '../../lib/i18n';
import type { Project } from '../../lib/types';
import { Button, Checkbox, Chip, Segmented, Spinner, TextField } from '../../ui/controls';
import { Icon } from '../../ui/Icon';
import { GroupBox } from '../../ui/layout';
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

export type AreaTaxValues = { size_m2: string; tax: string; tax_manual: boolean; tax_reason: string };

/** Design and Design checking tax of a project record: the area, the tax, and how it is calculated (or typed by hand, with a reason). */
export function AreaTaxSection({ kind, values, onValues, saved, errors, readOnly, onPay }: {
  kind: TaxKind; values: AreaTaxValues; onValues: (v: Partial<AreaTaxValues>) => void; saved?: Project; errors: Record<string, string>; readOnly: boolean; onPay?: () => void;
}) {
  const w = useTaxText();
  const { t, number } = useI18n();
  const tables = useAreaTaxTables();
  const kept = saved?.tax_rates ?? null;
  const today = ratesOf(tables.data, kind);
  const rates = kept ?? today;
  const area = Number(values.size_m2) || 0;
  const sum = rates ? calculateTax(area, rates) : null;
  const due = values.tax_manual ? Number(values.tax) || 0 : sum?.tax ?? 0;
  const paid = Number(saved?.paid ?? 0);
  const left = Math.max(0, due - paid);
  const older = kept && today && JSON.stringify(kept) !== JSON.stringify(today);
  return (
    <div className="col" style={{ gap: 14 }}>
      <AreaInput value={values.size_m2} onValue={(v) => onValues({ size_m2: v })} readOnly={readOnly} error={errors.size_m2} />
      <div className="tx-stats">
        <div><span>{w('due')}</span><b className="ltr">{number(due)} IQD</b></div>
        <div><span>{w('paid')}</span><b className="ltr c-green">{number(paid)} IQD</b></div>
        <div><span>{w('left')}</span><b className="ltr">{number(left)} IQD</b></div>
        {onPay && <Button icon="money" variant="primary" disabled={left === 0} onClick={onPay}>{t('payNew')}</Button>}
      </div>
      <GroupBox icon="chart" title={w('how')} columns={0}
        extra={<Checkbox label={w('byHand')} checked={values.tax_manual} disabled={readOnly} onValue={(on) => onValues({ tax_manual: on, tax: on && sum ? String(sum.tax) : values.tax })} />}>
        {values.tax_manual && (
          <div className="form-grid cols-2" style={{ marginBottom: 12 }}>
            <TextField label={`${w('due')} (IQD)`} required ltr inputMode="decimal" value={formatAmount(values.tax)} error={errors.tax} readOnly={readOnly} onValue={(v) => onValues({ tax: digits(formatAmount(v)) })} />
            <TextField label={w('reason')} required maxLength={255} value={values.tax_reason} error={errors.tax_reason} readOnly={readOnly} onValue={(v) => onValues({ tax_reason: v })} />
          </div>
        )}
        {rates ? <TaxBreakdown area={area} rates={rates} short /> : tables.isLoading && <Spinner />}
        {older && !values.tax_manual && <p className="muted small" style={{ margin: '10px 0 0' }}>{w('ownPrices')}</p>}
      </GroupBox>
    </div>
  );
}

/** The records of the same project at other bureaus: links only, never added together. */
export function SameProject({ project, onOpen, onAdd }: { project: Project; onOpen: (id: number) => void; onAdd?: (kind: TaxKind) => void }) {
  const w = useTaxText();
  const others = project.same_project ?? [];
  const free = TAX_KINDS.filter((k) => k !== project.tax_kind && !others.some((o) => o.tax_kind === k));
  if (others.length === 0 && !onAdd) return null;
  return (
    <GroupBox icon="link" title={w('same')} columns={0} className="span-2">
      <div className="col" style={{ gap: 8 }}>
        {others.map((o) => (
          <div key={o.id} className="row" style={{ gap: 10 }}>
            <TaxKindChip kind={o.tax_kind} />
            <button type="button" className="linkish" onClick={() => onOpen(o.id)}><span className="ltr">{o.bureau.keu_id}</span> · {o.bureau.name}</button>
          </div>
        ))}
        {onAdd && free.length > 0 && (
          <div className="row" style={{ gap: 8 }}>
            <span className="muted small">{w('addSame')}:</span>
            {free.map((k) => <Button key={k} size="sm" icon="plus" onClick={() => onAdd(k)}>{w(k)}</Button>)}
          </div>
        )}
        <span className="muted small">{w('sameHint')}</span>
      </div>
    </GroupBox>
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
