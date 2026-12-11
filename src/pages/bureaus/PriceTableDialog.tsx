import { useEffect, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { ApiError, api } from '../../lib/api';
import { useAuth } from '../../lib/auth';
import { useI18n } from '../../lib/i18n';
import { useLookups } from '../../lib/lookups';
import { MAX_FIELDS, usePrices } from '../../lib/prices';
import { Button, SelectField, Spinner } from '../../ui/controls';
import { Icon } from '../../ui/Icon';
import { Dialog, useToast } from '../../ui/popups';

const COUNTS = Array.from({ length: MAX_FIELDS }, (_, i) => i + 1);
const cell = (type: number, count: number) => `${type}-${count}`;
const digits = (v: string) => v.replace(/[^\d]/g, '').slice(0, 12);

/**
 * The yearly subscription prices: one price per bureau type and number of
 * fields (1, 2, 3, 4 or more). "Open new year" takes each bureau's price from
 * here. Changing a price does not change subscriptions already opened.
 */
export function PriceTableDialog({ onClose }: { onClose: () => void }) {
  const { t, number } = useI18n();
  const { can } = useAuth();
  const lookups = useLookups();
  const toast = useToast();
  const queryClient = useQueryClient();
  const prices = usePrices();
  const types = lookups.list('bureau-types');
  const edit = can('bureaus.prices');
  const [values, setValues] = useState<Record<string, string>>({});
  const [currency, setCurrency] = useState<'IQD' | 'USD'>('IQD');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!prices.data) return;
    const next: Record<string, string> = {};
    for (const p of prices.data) next[cell(p.bureau_type_id, p.field_count)] = String(Math.round(Number(p.yearly_amount)));
    setValues(next);
    if (prices.data[0]) setCurrency(prices.data[0].currency);
  }, [prices.data]);

  const save = async () => {
    setBusy(true);
    try {
      const rows = types.flatMap((type) => COUNTS.map((count) => ({
        bureau_type_id: type.id, field_count: count, yearly_amount: values[cell(type.id, count)] ?? '', currency,
      })));
      await api.put('/subscription-prices', { prices: rows });
      await queryClient.invalidateQueries({ queryKey: ['subscription-prices'] });
      toast(t('saved'));
      onClose();
    } catch (e) {
      toast(e instanceof ApiError ? e.message : t('error'), 'bad');
    } finally {
      setBusy(false);
    }
  };

  const fieldsLabel = (count: number) => (count === MAX_FIELDS ? `${number(count)}+ ${t('fieldsWord')}` : `${number(count)} ${count === 1 ? t('fieldWord') : t('fieldsWord')}`);

  return (
    <Dialog title={t('priceTable')} subtitle={t('priceTableSub')} icon="money" iconTone="green" width={760} closeOnOverlay={false} onClose={onClose}
      footer={edit
        ? <><span className="muted small grow">{t('priceTableKeeps')}</span><Button onClick={onClose}>{t('cancel')}</Button><Button variant="primary" icon="check" busy={busy} onClick={() => void save()}>{t('save')}</Button></>
        : <><span className="muted small grow">{t('priceTableReadOnly')}</span><Button variant="primary" onClick={onClose}>{t('close')}</Button></>}>
      {prices.isLoading ? <Spinner /> : (
        <div className="col" style={{ gap: 14 }}>
          <table className="price-table">
            <thead>
              <tr>
                <th>{t('bureauType')}</th>
                {COUNTS.map((c) => <th key={c}>{fieldsLabel(c)}</th>)}
              </tr>
            </thead>
            <tbody>
              {types.map((type) => (
                <tr key={type.id}>
                  <th scope="row"><span className="row" style={{ gap: 8 }}><span className="bureau-ico"><Icon name="building" size={14} /></span>{lookups.label('bureau-types', type.id)}</span></th>
                  {COUNTS.map((count) => {
                    const key = cell(type.id, count);
                    const v = values[key] ?? '';
                    return (
                      <td key={count}>
                        <div className={`price-cell ${v === '' ? 'empty' : ''}`}>
                          <input dir="ltr" inputMode="numeric" value={v === '' ? '' : Number(v).toLocaleString('en-US')} placeholder="—" readOnly={!edit}
                            aria-label={`${lookups.label('bureau-types', type.id)} · ${fieldsLabel(count)}`}
                            onChange={(e) => setValues({ ...values, [key]: digits(e.target.value) })} />
                          <span className="cur">{currency}</span>
                        </div>
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table>
          <div className="row" style={{ gap: 16, alignItems: 'flex-end' }}>
            <SelectField label={t('currency')} value={currency} onValue={(v) => setCurrency(v as 'IQD' | 'USD')} disabled={!edit}
              options={[{ value: 'IQD', label: 'IQD' }, { value: 'USD', label: 'USD' }]} fieldClass="price-currency" />
            <div className="note-box grow">
              <Icon name="alert" size={15} />
              <span>{t('priceTableHelp')}</span>
            </div>
          </div>
        </div>
      )}
    </Dialog>
  );
}
