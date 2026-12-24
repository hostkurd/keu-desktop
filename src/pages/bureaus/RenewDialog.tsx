import { useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { ApiError, api, type Single } from '../../lib/api';
import { useAuth } from '../../lib/auth';
import { useI18n } from '../../lib/i18n';
import { useLookups } from '../../lib/lookups';
import { MAX_FIELDS, usePrices } from '../../lib/prices';
import { Button, Checkbox, SelectField } from '../../ui/controls';
import { Icon } from '../../ui/Icon';
import { Dialog, useToast } from '../../ui/popups';
import { PriceTableDialog } from './PriceTableDialog';

type Source = 'table' | 'last_year';
type Result = {
  year: number; created: number; skipped_bureau_ids: number[]; linked_payments: number;
  skipped_reasons: Partial<Record<'no_fields' | 'no_price' | 'no_earlier_year', number>>;
};

/**
 * Opens a new subscription year for every bureau at once. Each bureau's price
 * comes from the price table (its type and number of fields), or is copied
 * from its previous year. Bureaus that already have the year are left alone,
 * so it is safe to run again.
 */
export function RenewDialog({ defaultYear, onClose }: { defaultYear: number; onClose: () => void }) {
  const { t, number } = useI18n();
  const { can } = useAuth();
  const lookups = useLookups();
  const toast = useToast();
  const queryClient = useQueryClient();
  const prices = usePrices();
  const now = new Date().getFullYear();
  const [year, setYear] = useState(String(Math.max(defaultYear, now)));
  const [source, setSource] = useState<Source>('table');
  const [installments, setInstallments] = useState('1');
  // Closed bureaus get no new year; bureaus on hold in the year are left out by the server.
  const statuses = lookups.list('bureau-statuses').filter((s) => s.kind !== 'closed');
  const [only, setOnly] = useState<number[]>(statuses.filter((s) => s.must_renew).map((s) => s.id));
  const [busy, setBusy] = useState(false);
  const [editPrices, setEditPrices] = useState(false);
  const [result, setResult] = useState<Result | null>(null);
  const priced = prices.data?.length ?? 0;
  const cells = lookups.list('bureau-types').length * MAX_FIELDS;

  const run = async () => {
    setBusy(true);
    try {
      const r = await api.post<Single<Result>>('/bureau-subscriptions/renew', {
        year: Number(year), price_source: source, installments: Number(installments), bureau_status_ids: only,
      });
      setResult(r.data);
      await queryClient.invalidateQueries({ queryKey: ['bureaus'] });
    } catch (e) {
      toast(e instanceof ApiError ? e.message : t('error'), 'bad');
    } finally {
      setBusy(false);
    }
  };

  if (editPrices) return <PriceTableDialog onClose={() => setEditPrices(false)} />;

  const reasons = result?.skipped_reasons ?? {};

  return (
    <Dialog title={t('openNewYearTitle')} icon="calendar" iconTone="green" width={600} closeOnOverlay={false} onClose={onClose}
      footer={result
        ? <><span className="grow" /><Button variant="primary" onClick={onClose}>{t('close')}</Button></>
        : <><span className="grow" /><Button onClick={onClose}>{t('cancel')}</Button><Button variant="primary" icon="calendar" busy={busy} onClick={() => void run()} disabled={only.length === 0 || (source === 'table' && priced === 0)}>{t('openYearButton')} {year}</Button></>}>
      {result ? (
        <div className="col" style={{ gap: 8 }}>
          <b>{t('yearOpened')} {result.year}</b>
          <span>{number(result.created)} {t('bureausGotYear')}</span>
          {result.linked_payments > 0 && <span>{number(result.linked_payments)} {t('renewLinkedPayments')}</span>}
          {result.skipped_bureau_ids.length > 0 && (
            <div className="dup-box">
              <b>{number(result.skipped_bureau_ids.length)} {t('bureausSkipped')}</b>
              {reasons.no_fields ? <span>· {number(reasons.no_fields)} {t('skippedNoFields')}</span> : null}
              {reasons.no_price ? <span>· {number(reasons.no_price)} {t('skippedNoPrice')}</span> : null}
              {reasons.no_earlier_year ? <span>· {number(reasons.no_earlier_year)} {t('skippedNoEarlier')}</span> : null}
            </div>
          )}
        </div>
      ) : (
        <div className="col" style={{ gap: 14 }}>
          <p className="muted" style={{ margin: 0 }}>{t('openNewYearHelp2')}</p>
          <div className="field">
            <span>{t('priceFrom')}</span>
            <div className="price-source" role="radiogroup">
              <button type="button" role="radio" aria-checked={source === 'table'} className={source === 'table' ? 'on' : ''} onClick={() => setSource('table')}>
                <b>{t('fromPriceTable')}</b>
                <small>{t('fromPriceTableSub')}</small>
              </button>
              <button type="button" role="radio" aria-checked={source === 'last_year'} className={source === 'last_year' ? 'on' : ''} onClick={() => setSource('last_year')}>
                <b>{t('sameAsLastYear')}</b>
                <small>{t('sameAsLastYearSub')}</small>
              </button>
            </div>
          </div>
          {source === 'table' && (
            <div className={priced === 0 ? 'dup-box' : 'note-box'} style={{ marginBottom: 0, flexDirection: 'row', alignItems: 'center' }}>
              <Icon name={priced === 0 ? 'alert' : 'money'} size={15} />
              <span className="grow">{priced === 0 ? t('priceTableEmpty') : `${number(priced)} / ${number(cells)} ${t('pricesSet')}`}</span>
              <Button size="sm" icon="edit" onClick={() => setEditPrices(true)}>{can('bureaus.prices') ? t('editPrices') : t('viewPrices')}</Button>
            </div>
          )}
          <div className="form-grid cols-2">
            <SelectField label={t('year')} value={year} onValue={setYear} options={[now - 1, now, now + 1].map((y) => ({ value: String(y), label: String(y) }))} />
            <SelectField label={t('installments')} value={installments} onValue={setInstallments}
              options={[{ value: '1', label: t('oneInstallment') }, { value: '2', label: `2 ${t('installmentsWord')}` }, { value: '4', label: `4 ${t('installmentsWord')}` }]} />
          </div>
          <div className="field">
            <span>{t('onlyBureausIn')}</span>
            <div className="row" style={{ flexWrap: 'wrap', gap: '6px 16px' }}>
              {statuses.map((s) => (
                <Checkbox key={s.id} label={lookups.label('bureau-statuses', s.id)} checked={only.includes(s.id)}
                  onValue={(on) => setOnly(on ? [...only, s.id] : only.filter((x) => x !== s.id))} />
              ))}
            </div>
          </div>
        </div>
      )}
    </Dialog>
  );
}
