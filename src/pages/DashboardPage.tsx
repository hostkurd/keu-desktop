import { useQuery } from '@tanstack/react-query';
import { api, type Page, type Single } from '../lib/api';
import { useAuth } from '../lib/auth';
import { useI18n } from '../lib/i18n';
import { usePayments } from './payments/PaymentDialog';
import { useLookups } from '../lib/lookups';
import type { Summary } from '../lib/types';
import { activityText } from '../lib/activity';
import { useDocs, useDocument } from '../shell/docs';
import { useEngineerDialog } from './engineers/EngineerDialog';
import { useBureauDialog } from './bureaus/BureauDialog';
import { Ribbon, RibbonButton, RibbonColumn, RibbonGroup, RibbonSmall } from '../shell/ribbon';
import { Button, Spinner } from '../ui/controls';
import { Icon, type IconName } from '../ui/Icon';
import { Avatar, Bar, Card, Stat } from '../ui/layout';

type Totals = { currencies: { currency: string; total: string; count: number; by_type: { type_id: number; total: string; count: number }[] }[] };
type SubsReport = { year: number; bureaus: number; currencies: { currency: string; paid: number; partly_paid: number; unpaid: number }[] };
type Activity = { id: number; user_name: string | null; action: string; subject_type: string; subject_id: number | null; created_at: string };

const COLORS = ['#1f7a3a', '#0b5cad', '#6941c6', '#b54708', '#475467'];

function monthRange() {
  const now = new Date();
  const pad = (n: number) => String(n).padStart(2, '0');
  const from = `${now.getFullYear()}-${pad(now.getMonth() + 1)}-01`;
  const to = `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(new Date(now.getFullYear(), now.getMonth() + 1, 0).getDate())}`;
  return { from, to };
}

export function DashboardPage() {
  const payments = usePayments();
  const { t, number, lang } = useI18n();
  const { user, can } = useAuth();
  const { open } = useDocs();
  const openEngineer = useEngineerDialog();
  const openBureau = useBureauDialog();
  const lookups = useLookups();
  useDocument(t('dashboard'), 'home');
  const year = new Date().getFullYear();
  const month = monthRange();

  const summary = useQuery({
    queryKey: ['summary'],
    queryFn: () => api.get<Single<Summary>>('/reports/summary').then((r) => r.data),
    enabled: can('reports.view'),
  });
  const income = useQuery({
    queryKey: ['income', month.from],
    queryFn: async () => {
      const payers = (['engineer', 'bureau'] as const).filter((p) => can(`payments.${p}s.view`));
      const parts = await Promise.all(payers.map((payer) => api.get<Single<Totals>>('/payments/totals', { payer, ...month }).then((r) => r.data)));
      // Per currency, then per type: never add IQD and USD together.
      const out: Record<string, { total: number; byType: Record<number, number> }> = {};
      for (const part of parts) {
        for (const c of part.currencies) {
          const slot = (out[c.currency] ??= { total: 0, byType: {} });
          slot.total += Number(c.total);
          for (const b of c.by_type) slot.byType[b.type_id] = (slot.byType[b.type_id] ?? 0) + Number(b.total);
        }
      }
      return out;
    },
    enabled: can('payments.engineers.view') || can('payments.bureaus.view'),
  });
  const subs = useQuery({
    queryKey: ['subs-report', year],
    queryFn: () => api.get<Single<SubsReport>>('/reports/subscriptions', { year }).then((r) => r.data),
    enabled: can('reports.view'),
  });
  const activity = useQuery({
    queryKey: ['activity', 'recent'],
    queryFn: () => api.get<Page<Activity>>('/activity', { per_page: 6 }),
    enabled: can('activity.view'),
  });

  const s = summary.data;
  const iqd = income.data?.IQD;
  const usd = income.data?.USD;
  const unpaid = subs.data?.currencies.reduce((n, c) => n + c.unpaid + c.partly_paid, 0);
  const hour = new Date().getHours();
  const greet = hour < 12 ? t('goodMorning') : hour < 17 ? t('goodDay') : t('goodEvening');
  const today = new Intl.DateTimeFormat(lang === 'ku' ? 'ckb-IQ' : 'en-GB', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric', numberingSystem: 'latn' }).format(new Date());

  const typeRows = iqd ? Object.entries(iqd.byType).sort((a, b) => b[1] - a[1]) : [];
  const typeMax = Math.max(1, ...typeRows.map(([, v]) => v));

  return (
    <div style={{ flex: 1, minWidth: 0, overflow: 'auto', padding: '20px 22px', display: 'flex', flexDirection: 'column', gap: 16, background: 'var(--soft)' }}>
      <Ribbon>
        <RibbonGroup label={t('new')}>
          <RibbonButton icon="userplus" label={t('rbEngineer')} onClick={() => openEngineer('new')} disabled={!can('engineers.create')} />
          <RibbonButton changes icon="building" tone="violet" label={t('rbBureau')} onClick={() => openBureau('new')} disabled={!can('bureaus.create')} />
          <RibbonButton icon="money" tone="green" label={t('rbPayment')} onClick={() => payments.newPayment()} disabled={!can('payments.engineers.create') && !can('payments.bureaus.create')} />
        </RibbonGroup>
        <RibbonGroup label={t('openGroup')}>
          <RibbonButton icon="users" label={t('rbEngineers')} onClick={() => open('/engineers')} disabled={!can('engineers.view')} />
          <RibbonButton icon="list" tone="violet" label={t('rbBureaus')} onClick={() => open('/bureaus')} disabled={!can('bureaus.view')} />
          <RibbonButton icon="receipt" tone="green" label={t('rbReceipts')} onClick={() => open('/payments')} disabled={!can('payments.engineers.view') && !can('payments.bureaus.view')} />
        </RibbonGroup>
        <RibbonGroup label={t('reports')}>
          <RibbonButton icon="chart" tone="amber" label={t('rbSummary')} onClick={() => open('/reports')} disabled={!can('reports.view')} />
          <RibbonColumn>
            <RibbonSmall icon="calendar" tone="red" label={`${t('rbUnpaidYear')} ${year}`} onClick={() => open('/reports')} />
            <RibbonSmall icon="clock" label={t('rbActivity')} onClick={() => open('/admin')} disabled={!can('activity.view')} />
          </RibbonColumn>
        </RibbonGroup>
        <RibbonGroup label={t('general')}>
          <RibbonButton icon="refresh" label={t('rbRefresh')} onClick={() => { summary.refetch(); income.refetch(); subs.refetch(); activity.refetch(); }} />
        </RibbonGroup>
      </Ribbon>

      <div className="row" style={{ gap: 12 }}>
        <div className="col grow">
          <span style={{ fontSize: 20, fontWeight: 700 }}>{greet}، {user?.name}</span>
          <span className="muted">{today}</span>
        </div>
        {can('engineers.create') && <Button icon="userplus" onClick={() => openEngineer('new')}>{t('addEngineer')}</Button>}
        <Button icon="money" variant="primary" onClick={() => payments.newPayment()} disabled={!can('payments.engineers.create') && !can('payments.bureaus.create')}>{t('newPayment')}</Button>
      </div>

      {summary.isLoading && <Spinner />}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, minmax(0, 1fr))', gap: 14 }}>
        <Stat icon="users" tone="blue" label={t('engineersRegistered')} value={s ? number(s.engineers.total) : '—'} sub={s ? `${number(s.engineers.living)} ${t('living')}` : undefined} onClick={() => open('/engineers')} />
        <Stat icon="building" tone="violet" label={t('bureaus')} value={s ? number(s.bureaus.total) : '—'} sub={s ? `${number(s.bureaus.owner_not_linked)} ${t('ownerNotLinked')}` : undefined} onClick={() => open('/bureaus')} />
        <Stat icon="project" tone="amber" label={t('projects')} value={s ? number(s.projects) : '—'} />
        <Stat icon="money" tone="green" label={t('incomeThisMonth')} value={iqd ? `${number(iqd.total)} IQD` : '0 IQD'} sub={usd ? `${number(usd.total)} USD` : '0 USD'} />
      </div>

      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, minmax(0, 1fr))', gap: 14 }}>
        <Card title={t('todo')} icon="alert" tone="amber" style={{ gridColumn: 'span 2' }}>
          {s && s.bureaus.owner_not_linked > 0 && (
            <Todo icon="link" tone="amber" count={number(s.bureaus.owner_not_linked)} text={t('todoOwners')} action={t('show')} onClick={() => open('/bureaus')} />
          )}
          {unpaid !== undefined && (
            <Todo icon="calendar" tone="red" count={number(unpaid)} text={`${t('todoUnpaid')} ${year}`} action={t('show')} onClick={() => open('/reports')} />
          )}
          {subs.data && subs.data.bureaus === 0 && (
            <Todo icon="refresh" tone="blue" count="!" text={`${t('todoRenew')} ${year}`} action={t('show')} onClick={() => open('/bureaus')} />
          )}
          {!s && !subs.data && <div className="empty">{t('noResults')}</div>}
        </Card>
        <Card title={t('incomeByType')} icon="pie" tone="green">
          <div className="col" style={{ padding: '14px 16px', gap: 14 }}>
            {typeRows.length === 0 && <span className="muted">{t('noPaymentsThisMonth')}</span>}
            {typeRows.map(([type, total], i) => (
              <Bar key={type} label={lookups.label('payment-types', Number(type))} value={`${number(total)} IQD`} percent={(total / typeMax) * 100} color={COLORS[i % COLORS.length]} />
            ))}
            {usd && <span className="muted small">USD: {number(usd.total)}</span>}
            <span className="muted small">{t('currenciesApart')}</span>
          </div>
        </Card>
      </div>

      {can('activity.view') && (
        <Card title={t('activity')} icon="clock" tone="gray" actions={<button type="button" className="small" style={{ border: 'none', background: 'none', color: 'var(--accent)', cursor: 'pointer' }} onClick={() => open('/admin')}>{t('all')}</button>}>
          {(activity.data?.data ?? []).map((a) => (
            <div key={a.id} className="row" style={{ gap: 10, padding: '9px 16px', borderBottom: '1px solid var(--line-2)' }}>
              <Avatar name={a.user_name} />
              <span className="grow"><b>{a.user_name ?? t('system')}</b> {activityText(lang, a.action, a.subject_type, a.subject_id)}</span>
              <span className="muted small ltr">{a.created_at}</span>
            </div>
          ))}
          {activity.data?.data.length === 0 && <div className="empty">{t('noResults')}</div>}
        </Card>
      )}
    </div>
  );
}

function Todo({ icon, tone, count, text, action, onClick }: { icon: IconName; tone: string; count: string; text: string; action: string; onClick: () => void }) {
  const bg: Record<string, string> = { amber: '#fff1e3', red: '#fdeceb', blue: '#e7f0fb' };
  return (
    <div className="row" style={{ gap: 12, padding: '11px 16px', borderBottom: '1px solid var(--line-2)' }}>
      <span className={`c-${tone}`} style={{ width: 32, height: 32, borderRadius: 8, background: bg[tone], display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
        <Icon name={icon} />
      </span>
      <span className="grow"><b>{count}</b> {text}</span>
      <Button size="sm" onClick={onClick}>{action}</Button>
    </div>
  );
}
