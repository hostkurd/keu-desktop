import { useState, type ReactNode } from 'react';
import { useQuery } from '@tanstack/react-query';
import { api, type Single } from '../../lib/api';
import { useI18n } from '../../lib/i18n';
import type { PaymentTotals } from '../../lib/types';
import { Button, Spinner } from '../../ui/controls';
import { Icon } from '../../ui/Icon';
import { Dialog } from '../../ui/popups';
import { PrintArea, printNow } from '../../ui/print';
import { periodAt, shiftPeriod, today, useMoney, usePaymentType } from './common';

type Row = { key: string | number; label: ReactNode; count: number; iqd: string | null; usd: string | null };

/** The totals of one day: per payment type and per staff member, IQD and USD apart. */
export function DayTotalsDialog({ day: first, onClose }: { day: string; onClose: () => void }) {
  const { t, dir } = useI18n();
  const money = useMoney();
  const typeName = usePaymentType();
  const [day, setDay] = useState(first);
  const totals = useQuery({
    queryKey: ['payment-totals', 'day', day],
    queryFn: () => api.get<Single<PaymentTotals>>('/payments/totals', { from: day, to: day }).then((r) => r.data),
  });
  const data = totals.data;

  const byType: Row[] = [];
  for (const c of data?.currencies ?? []) {
    for (const bt of c.by_type) {
      let row = byType.find((r) => r.key === bt.type_id);
      if (!row) byType.push(row = { key: bt.type_id, label: typeName({ type_id: bt.type_id }), count: 0, iqd: null, usd: null });
      row.count += bt.count;
      if (c.currency === 'IQD') row.iqd = bt.total; else row.usd = bt.total;
    }
  }
  const byUser: Row[] = (data?.by_user ?? []).map((u) => ({
    key: u.user_id ?? 0, label: u.name ?? t('payUnknownUser'), count: u.count,
    iqd: u.currencies.find((c) => c.currency === 'IQD')?.total ?? null, usd: u.currencies.find((c) => c.currency === 'USD')?.total ?? null,
  }));
  const sum = (c: 'IQD' | 'USD') => data?.currencies.find((x) => x.currency === c)?.total ?? null;
  const count = (data?.currencies ?? []).reduce((n, c) => n + c.count, 0);
  const total: Row = { key: 'total', label: t('payTotal'), count, iqd: sum('IQD'), usd: sum('USD') };
  const voided = data?.voided;

  const table = (head: string, rows: Row[], cls = 'grid') => (
    <table className={cls} style={cls === 'grid' ? { border: '1px solid var(--line)', borderRadius: 8, overflow: 'hidden' } : undefined}>
      <thead><tr><th>{head}</th><th style={{ textAlign: 'right', width: '16%' }}>{t('payReceipts')}</th><th style={{ textAlign: 'right', width: '22%' }}>IQD</th><th style={{ textAlign: 'right', width: '16%' }}>USD</th></tr></thead>
      <tbody>
        {[...rows, total].map((r) => (
          <tr key={r.key}>
            <td style={r === total ? { fontWeight: 700, background: 'var(--soft)' } : undefined}>{r.label}</td>
            {[r.count, r.iqd === null ? '—' : money(r.iqd), r.usd === null ? '—' : money(r.usd)].map((v, i) => (
              <td key={i} className="ltr" style={{ textAlign: 'right', ...(r === total ? { fontWeight: 700, background: 'var(--soft)' } : {}) }}>{v}</td>
            ))}
          </tr>
        ))}
      </tbody>
    </table>
  );
  const voidText = voided && voided.count > 0
    ? <>{t('payVoidLine')} {voided.count} {t('payReceiptsWord')} (<span className="ltr">{voided.currencies.map((c) => money(c.total, c.currency)).join(' · ')}</span>)</>
    : null;
  const [prev, next] = dir === 'rtl' ? (['chevr', 'chevl'] as const) : (['chevl', 'chevr'] as const);

  return (
    <Dialog title={t('payDayTitle')} subtitle={t('payAll')} icon="chart" width={640} onClose={onClose}
      footer={<><span className="grow" /><Button onClick={onClose}>{t('close')}</Button><Button variant="primary" icon="print" disabled={!data} onClick={() => printNow('A4')}>{t('payPrint')}</Button></>}>
      <div className="col" style={{ gap: 14 }}>
        <div className="row" style={{ gap: 6 }}>
          <Button size="sm" aria-label="‹" onClick={() => setDay(shiftPeriod(periodAt('day', day), -1).from)}><Icon name={prev} size={16} /></Button>
          <span className="chip info pay-period">{day === today() ? `${t('payToday')} · ` : ''}<span className="ltr">{day}</span></span>
          <Button size="sm" aria-label="›" disabled={day >= today()} onClick={() => setDay(shiftPeriod(periodAt('day', day), 1).from)}><Icon name={next} size={16} /></Button>
          <span className="grow" />
          {totals.isFetching && <Spinner size={16} />}
          {sum('IQD') && <b className="ltr c-green">{money(sum('IQD'), 'IQD')}</b>}
          {sum('IQD') && sum('USD') && <span className="muted">·</span>}
          {sum('USD') && <b className="ltr c-blue">{money(sum('USD'), 'USD')}</b>}
        </div>
        {data && count === 0 && !voidText ? (
          <div className="empty">{t('payNoPayments')}</div>
        ) : (
          <>
            <div className="col" style={{ gap: 6 }}><b className="small">{t('payByType')}</b>{table(t('type'), byType)}</div>
            <div className="col" style={{ gap: 6 }}><b className="small">{t('payByUser')}</b>{table(t('payRecordedBy'), byUser)}</div>
          </>
        )}
        {voidText && <p className="small row" style={{ margin: 0, color: 'var(--c-red)', gap: 6 }}><Icon name="void" size={13} />{voidText}</p>}
      </div>
      {data && (
        <PrintArea>
          <div className="totals-print" dir={dir}>
            <h3 style={{ margin: '0 0 4px' }}>{t('payRcUnion')} · {t('payDayTitle')}</h3>
            <p style={{ margin: '0 0 12px' }} dir="ltr">{day}</p>
            <b>{t('payByType')}</b>{table(t('type'), byType, '')}
            <b>{t('payByUser')}</b>{table(t('payRecordedBy'), byUser, '')}
            {voidText && <p>{voidText}</p>}
          </div>
        </PrintArea>
      )}
    </Dialog>
  );
}
