import { useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { ApiError, api, type Single } from '../../lib/api';
import { useI18n } from '../../lib/i18n';
import { useLookups } from '../../lib/lookups';
import { Button, Checkbox, SelectField } from '../../ui/controls';
import { LookupPicker } from '../../ui/LookupPicker';
import { Dialog, useToast } from '../../ui/popups';

type Result = { year: number; created: number; skipped_bureau_ids: number[]; linked_payments: number };

/**
 * Opens a new subscription year for every bureau at once: each bureau gets a
 * row for the year copied from its previous year. Safe to run again.
 */
export function RenewDialog({ defaultYear, onClose }: { defaultYear: number; onClose: () => void }) {
  const { t, number } = useI18n();
  const lookups = useLookups();
  const toast = useToast();
  const queryClient = useQueryClient();
  const now = new Date().getFullYear();
  const [year, setYear] = useState(String(Math.max(defaultYear, now)));
  const [plan, setPlan] = useState('1');
  const [installments, setInstallments] = useState('1');
  const statuses = lookups.list('bureau-statuses');
  const [only, setOnly] = useState<number[]>(statuses.filter((s) => s.id === 1).map((s) => s.id));
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<Result | null>(null);

  const run = async () => {
    setBusy(true);
    try {
      const r = await api.post<Single<Result>>('/bureau-subscriptions/renew', {
        year: Number(year), plan_id: plan ? Number(plan) : null, installments: Number(installments), bureau_status_ids: only,
      });
      setResult(r.data);
      await queryClient.invalidateQueries({ queryKey: ['bureaus'] });
    } catch (e) {
      toast(e instanceof ApiError ? e.message : t('error'), 'bad');
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog title={t('openNewYearTitle')} icon="calendar" iconTone="green" width={560} closeOnOverlay={false} onClose={onClose}
      footer={result
        ? <><span className="grow" /><Button variant="primary" onClick={onClose}>{t('close')}</Button></>
        : <><span className="grow" /><Button onClick={onClose}>{t('cancel')}</Button><Button variant="primary" icon="calendar" busy={busy} onClick={() => void run()} disabled={only.length === 0}>{t('openYearButton')} {year}</Button></>}>
      {result ? (
        <div className="col" style={{ gap: 8 }}>
          <b>{t('yearOpened')} {result.year}</b>
          <span>{number(result.created)} {t('bureausGotYear')}</span>
          {result.skipped_bureau_ids.length > 0 && <span className="muted">{number(result.skipped_bureau_ids.length)} {t('bureausSkipped')}</span>}
        </div>
      ) : (
        <div className="col" style={{ gap: 14 }}>
          <p className="muted" style={{ margin: 0 }}>{t('openNewYearHelp')}</p>
          <div className="form-grid cols-2">
            <SelectField label={t('year')} value={year} onValue={setYear} options={[now - 1, now, now + 1].map((y) => ({ value: String(y), label: String(y) }))} />
            <SelectField label={t('installments')} value={installments} onValue={setInstallments}
              options={[{ value: '1', label: t('oneInstallment') }, { value: '2', label: `2 ${t('installmentsWord')}` }, { value: '4', label: `4 ${t('installmentsWord')}` }]} />
            <LookupPicker label={t('planForNew')} type="subscription-plans" value={plan} onValue={setPlan} fieldClass="span-2" />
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
