import { useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { ApiError, api, type Single } from '../../lib/api';
import { useI18n } from '../../lib/i18n';
import type { Payment } from '../../lib/types';
import { Button, TextArea } from '../../ui/controls';
import { Icon } from '../../ui/Icon';
import { Dialog, useToast } from '../../ui/popups';
import { useMoney, usePaymentDetail, usePaymentType } from './common';

/** Void a payment (Super Admin): it stays on record, marked void, with the reason. */
export function VoidDialog({ payment, onClose, onDone }: { payment: Payment; onClose: () => void; onDone?: (p: Payment) => void }) {
  const { t } = useI18n();
  const money = useMoney();
  const typeName = usePaymentType();
  const detail = usePaymentDetail();
  const toast = useToast();
  const queryClient = useQueryClient();
  const [reason, setReason] = useState('');
  const [error, setError] = useState<string | undefined>();
  const [busy, setBusy] = useState(false);

  const save = async () => {
    if (reason.trim() === '') return setError(t('payRequired'));
    setBusy(true);
    try {
      const done = await api.post<Single<Payment>>(`/payments/${payment.id}/void`, { reason: reason.trim() });
      toast(t('payVoidDone'));
      await queryClient.invalidateQueries();
      onDone?.(done.data);
      onClose();
    } catch (e) {
      if (e instanceof ApiError && e.field('reason')) setError(e.field('reason'));
      else toast(e instanceof ApiError ? e.message : t('error'), 'bad');
    } finally {
      setBusy(false);
    }
  };

  const what = [typeName(payment), detail(payment)].filter(Boolean).join(' · ');
  return (
    <Dialog
      title={t('payVoidTitle')} icon="void" iconTone="red" width={470} closeOnOverlay={false} onClose={onClose}
      footer={<><span className="grow" /><Button onClick={onClose}>{t('cancel')}</Button><Button variant="danger" icon="void" busy={busy} onClick={() => void save()}>{t('payVoidBtn')}</Button></>}
    >
      <div className="col" style={{ gap: 12 }}>
        <div className="card row" style={{ padding: '10px 12px', gap: 10 }}>
          <Icon name="receipt" className="c-gray" size={20} />
          <div className="col grow" style={{ minWidth: 0 }}>
            <b>{t('payColReceipt')} {payment.receipt_no ?? '—'} · <span className="ltr">{money(payment.amount, payment.currency)}</span></b>
            <span className="muted small">{what} · <span className="ltr">{payment.payer_no}</span> · {payment.payer_name}</span>
          </div>
        </div>
        <TextArea label={<>{t('payVoidReason')}<span className="req"> *</span></>} rows={3} value={reason} placeholder={t('payVoidPh')} error={error}
          onValue={(v) => { setReason(v); setError(undefined); }} maxLength={255} />
        <p className="muted small" style={{ margin: 0 }}>{t('payVoidExplain')}</p>
        <p className="small row" style={{ margin: 0, color: 'var(--warn)', gap: 6 }}><Icon name="lock" size={13} />{t('payVoidWho')}</p>
      </div>
    </Dialog>
  );
}
