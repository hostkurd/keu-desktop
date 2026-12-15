import { useEffect, useState, type ReactNode } from 'react';
import { useQuery } from '@tanstack/react-query';
import { api, type Single } from '../lib/api';
import { useAuth } from '../lib/auth';
import { useI18n, type Lang } from '../lib/i18n';
import { usePayments } from './payments/PaymentDialog';
import { useLookups } from '../lib/lookups';
import { useDocs, useDocument } from '../shell/docs';
import { useEngineerDialog } from './engineers/EngineerDialog';
import { useBureauDialog } from './bureaus/BureauDialog';
import { Ribbon, RibbonButton, RibbonColumn, RibbonGroup, RibbonSmall } from '../shell/ribbon';
import { Button, Segmented } from '../ui/controls';
import { Icon, type IconName } from '../ui/Icon';
import { Avatar } from '../ui/layout';
import { QUIET_ACTIONS, activityWords, dashText } from './dashboard/text';

/**
 * The home screen (Khalat, 2026-12-15: "more professional"). Everything comes
 * from one request, GET /dashboard, which leaves out what the user may not see.
 */
type Money = { IQD: string; USD: string };
type Receipt = { id: number; receipt_no: string | null; payer_kind: 'engineer' | 'bureau'; payer_name: string; payer_no: number; type_id: number; amount: string; currency: 'IQD' | 'USD'; created_at: string };
type ActivityRow = { id: number; user_name: string | null; action: string; subject_type: string; subject_id: number | null; subject_label: string | null; created_at: string };
export type DashboardData = {
  generated_at: string;
  engineers?: { living: number; total: number; new_this_month: number; new_last_month: number };
  fees?: { owing: number; owed: string };
  bureaus?: { active: number; total: number; owner_not_linked: number; missing_head: number; subs_year: number; subs_opened: boolean; unpaid_subs: number };
  projects?: { active: number; total: number; new_this_month: number };
  income?: { months: ({ month: string } & Money)[]; by_type: ({ type_id: number; count: number } & Money)[] };
  today?: { receipts: Receipt[]; totals: { currency: string; total: string; count: number }[] };
  computers_waiting?: number;
  license_days_left?: number | null;
  activity?: ActivityRow[];
};

const TYPE_COLORS = ['#0b5cad', '#1f7a3a', '#6941c6', '#b54708', '#0e7490', '#475467'];

// Kurdish names written out: not every Windows/WebView2 has the ckb locale.
const KU_MONTHS = ['کانوونی دووەم', 'شوبات', 'ئازار', 'نیسان', 'ئایار', 'حوزەیران', 'تەمووز', 'ئاب', 'ئەیلوول', 'تشرینی یەکەم', 'تشرینی دووەم', 'کانوونی یەکەم'];
const KU_DAYS = ['یەکشەممە', 'دووشەممە', 'سێشەممە', 'چوارشەممە', 'پێنجشەممە', 'هەینی', 'شەممە'];
function longDate(lang: Lang, d: Date) {
  if (lang === 'en') return new Intl.DateTimeFormat('en-GB', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }).format(d);
  return `${KU_DAYS[d.getDay()]}، ${d.getDate()}ی ${KU_MONTHS[d.getMonth()]} ${d.getFullYear()}`;
}
function monthName(lang: Lang, ym: string) {
  const [y, m] = ym.split('-').map(Number);
  return lang === 'ku' ? KU_MONTHS[m - 1] : new Intl.DateTimeFormat('en-GB', { month: 'short' }).format(new Date(y, m - 1, 1));
}
function clock(lang: Lang, iso: string) {
  const d = new Date(iso);
  return lang === 'en' ? d.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' }) : `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
}

export function DashboardPage() {
  const payments = usePayments();
  const { t, number, lang } = useI18n();
  const d = dashText(lang);
  const { user, can } = useAuth();
  const { open } = useDocs();
  const openEngineer = useEngineerDialog();
  const openBureau = useBureauDialog();
  const lookups = useLookups();
  useDocument(t('dashboard'), 'home');
  const [currency, setCurrency] = useState<'IQD' | 'USD'>('IQD');

  // Refreshes itself every 5 minutes (and when the connection comes back).
  const dash = useQuery({
    queryKey: ['dashboard'],
    queryFn: () => api.get<Single<DashboardData>>('/dashboard').then((r) => r.data),
    refetchInterval: 5 * 60_000,
  });
  const data = dash.data;
  const year = new Date().getFullYear();
  const hour = new Date().getHours();
  const greet = hour < 12 ? t('goodMorning') : hour < 17 ? t('goodDay') : t('goodEvening');
  const money = (v: string | number, cur: string) => `${number(Math.round(Number(v)))} ${cur}`;

  const months = data?.income?.months ?? [];
  const thisMonth = months[months.length - 1];
  const lastMonth = months[months.length - 2];
  const delta = (now?: number, before?: number) => (now === undefined || !before ? null : Math.round(((now - before) / before) * 100));

  const attention: { icon: IconName; tone: string; count: string; text: string; go: () => void }[] = [];
  if (data?.license_days_left != null && data.license_days_left <= 30) attention.push({ icon: 'key', tone: 'red', count: '!', text: d('licenseSoon', { n: number(data.license_days_left) }), go: () => open('/admin/license') });
  if (data?.computers_waiting) attention.push({ icon: 'monitor', tone: 'amber', count: number(data.computers_waiting), text: d('pcsWaiting'), go: () => open('/admin/computers') });
  if (data?.bureaus && !data.bureaus.subs_opened) attention.push({ icon: 'calendar', tone: 'blue', count: '!', text: d('subsNotOpened', { year }), go: () => open('/bureaus') });
  if (data?.bureaus?.unpaid_subs) attention.push({ icon: 'calendar', tone: 'red', count: number(data.bureaus.unpaid_subs), text: d('unpaidSubs', { year }), go: () => open('/bureaus') });
  if (data?.fees?.owing) attention.push({ icon: 'money', tone: 'red', count: number(data.fees.owing), text: d('owingFees'), go: () => open('/engineers') });
  if (data?.bureaus?.missing_head) attention.push({ icon: 'crown', tone: 'amber', count: number(data.bureaus.missing_head), text: d('missingHead'), go: () => open('/bureaus') });
  if (data?.bureaus?.owner_not_linked) attention.push({ icon: 'link', tone: 'amber', count: number(data.bureaus.owner_not_linked), text: d('ownersNotLinked'), go: () => open('/bureaus') });

  const byType = (data?.income?.by_type ?? []).map((r) => ({ ...r, v: Number(r[currency]) })).filter((r) => r.v > 0).sort((a, b) => b.v - a.v);
  const typeTotal = byType.reduce((n, r) => n + r.v, 0);
  const activity = (data?.activity ?? []).filter((a) => a.user_name && !QUIET_ACTIONS.has(a.action)).slice(0, 7);
  const canPay = can('payments.engineers.create') || can('payments.bureaus.create');

  return (
    <div className="dash">
      <Ribbon>
        <RibbonGroup label={t('new')}>
          <RibbonButton icon="money" tone="green" label={t('rbPayment')} onClick={() => payments.newPayment()} disabled={!canPay} />
          <RibbonButton icon="userplus" label={t('rbEngineer')} onClick={() => openEngineer('new')} disabled={!can('engineers.create')} />
          <RibbonButton changes icon="building" tone="violet" label={t('rbBureau')} onClick={() => openBureau('new')} disabled={!can('bureaus.create')} />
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
          <RibbonButton icon="refresh" label={t('rbRefresh')} onClick={() => void dash.refetch()} shortcut="F5" />
        </RibbonGroup>
      </Ribbon>

      <header className="dash-head">
        <div className="col grow" style={{ gap: 2 }}>
          <h1>{greet}، {user?.name}</h1>
          <span className="muted">{longDate(lang, new Date())}</span>
        </div>
        {data && <span className="muted small">{d('updated', { time: clock(lang, data.generated_at) })}</span>}
        <button type="button" className="icon-btn" title={d('refresh')} aria-label={d('refresh')} onClick={() => void dash.refetch()}>
          <Icon name="refresh" size={16} className={dash.isFetching ? 'spin' : ''} />
        </button>
      </header>

      <div className="kpis">
        {data?.engineers && (
          <Kpi icon="users" tone="blue" label={d('activeEngineers')} value={number(data.engineers.living)} sub={d('ofTotal', { n: number(data.engineers.total) })} onClick={() => open('/engineers')} />
        )}
        {data?.engineers && (
          <Kpi icon="userplus" tone="blue" label={d('newMembers')} value={number(data.engineers.new_this_month)}
            change={delta(data.engineers.new_this_month, data.engineers.new_last_month)} sub={d('lastMonth', { n: number(data.engineers.new_last_month) })} onClick={() => open('/engineers')} />
        )}
        {data?.bureaus && (
          <Kpi icon="building" tone="violet" label={d('activeBureaus')} value={number(data.bureaus.active)} sub={d('ofTotal', { n: number(data.bureaus.total) })} onClick={() => open('/bureaus')} />
        )}
        {data?.projects && (
          <Kpi icon="project" tone="amber" label={d('projects')} value={number(data.projects.active)} sub={d('newThisMonth', { n: number(data.projects.new_this_month) })} onClick={() => open('/projects')} />
        )}
        {thisMonth && (
          <Kpi icon="money" tone="green" label={d('incomeMonth')} value={<bdi>{money(thisMonth.IQD, 'IQD')}</bdi>} change={delta(Number(thisMonth.IQD), lastMonth ? Number(lastMonth.IQD) : undefined)}
            sub={<>{d('vsLast')}{Number(thisMonth.USD) > 0 && <> · <bdi>{money(thisMonth.USD, 'USD')}</bdi></>}</>} onClick={() => open('/payments')} />
        )}
        {data?.fees && (
          <Kpi icon="calendar" tone="red" label={d('owing')} value={number(data.fees.owing)} sub={<bdi>{d('owed', { amount: money(data.fees.owed, 'IQD') })}</bdi>} onClick={() => open('/engineers')} />
        )}
        {!data && Array.from({ length: 6 }, (_, i) => <div key={i} className="kpi card skeleton" />)}
      </div>

      {data?.income && (
        <div className="dash-row" style={{ gridTemplateColumns: 'minmax(0, 2fr) minmax(0, 1fr)' }}>
          <section className="card">
            <div className="card-head">
              <Icon name="chart" className="c-green" />
              <span className="grow">{d('income12')}</span>
              <Segmented value={currency} onValue={setCurrency} options={[{ value: 'IQD', label: 'IQD' }, { value: 'USD', label: 'USD' }]} />
            </div>
            <IncomeChart months={months} currency={currency} lang={lang} number={number} />
          </section>
          <section className="card">
            <div className="card-head"><Icon name="pie" className="c-green" /><span className="grow">{d('byType')}</span></div>
            <div className="col" style={{ padding: '12px 16px 14px', gap: 11 }}>
              {byType.length === 0 && <span className="muted">{d('noIncome')}</span>}
              {byType.length > 0 && (
                <div className="type-stack" aria-hidden>
                  {byType.map((r, i) => <span key={r.type_id} style={{ width: `${(r.v / typeTotal) * 100}%`, background: TYPE_COLORS[i % TYPE_COLORS.length] }} />)}
                </div>
              )}
              {byType.map((r, i) => (
                <div key={r.type_id} className="row small" style={{ gap: 8 }}>
                  <span className="dot" style={{ background: TYPE_COLORS[i % TYPE_COLORS.length], borderRadius: 2 }} />
                  <span className="grow">{lookups.label('payment-types', r.type_id)}</span>
                  <span className="muted">{number(Math.round((r.v / typeTotal) * 100))}%</span>
                  <b style={{ minWidth: 120, textAlign: 'end' }}><bdi>{money(r.v, currency)}</bdi></b>
                </div>
              ))}
              {byType.length > 0 && (
                <div className="row small" style={{ gap: 8, borderTop: '1px solid var(--line-2)', paddingTop: 9 }}>
                  <span className="grow">{d('total')}</span>
                  <b><bdi>{money(typeTotal, currency)}</bdi></b>
                </div>
              )}
              <span className="muted" style={{ fontSize: 11.5 }}>{d('apart')}</span>
            </div>
          </section>
        </div>
      )}

      <div className="dash-row" style={{ gridTemplateColumns: data?.today ? 'minmax(0, 1fr) minmax(0, 1.25fr)' : 'minmax(0, 1fr)' }}>
        <section className="card">
          <div className="card-head">
            <Icon name="alert" className={attention.length ? 'c-amber' : 'c-green'} />
            <span className="grow">{d('attention')}</span>
            {attention.length > 0 && <span className="count-pill">{number(attention.length)}</span>}
          </div>
          {data && attention.length === 0 && (
            <div className="row" style={{ gap: 10, padding: '18px 16px', color: 'var(--c-green)' }}><Icon name="check" />{d('allClear')}</div>
          )}
          {attention.map((a, i) => (
            <div key={i} className="todo-row">
              <span className={`todo-ico t-${a.tone}`}><Icon name={a.icon} size={16} /></span>
              <span className="grow"><b className="todo-n">{a.count}</b> {a.text}</span>
              <Button size="sm" onClick={a.go}>{d('open')}</Button>
            </div>
          ))}
        </section>

        {data?.today && (
          <section className="card">
            <div className="card-head">
              <Icon name="receipt" className="c-green" />
              <span className="grow">{d('todayPayments')}</span>
              <button type="button" className="link-btn small" onClick={() => open('/payments')}>{d('allPayments')}</button>
            </div>
            {data.today.receipts.length === 0 ? <div className="empty">{d('noPaymentsToday')}</div> : (
              <table className="mini-table">
                <thead><tr><th>{d('receipt')}</th><th>{d('payer')}</th><th>{d('type')}</th><th style={{ textAlign: 'end' }}>{d('amount')}</th><th>{d('time')}</th></tr></thead>
                <tbody>
                  {data.today.receipts.slice(0, 8).map((r) => (
                    <tr key={r.id} onDoubleClick={() => open('/payments')}>
                      <td className="ltr">{r.receipt_no ?? '—'}</td>
                      <td><span className="row" style={{ gap: 6 }}><Icon name={r.payer_kind === 'engineer' ? 'user' : 'building'} size={13} className="muted" />{r.payer_name}</span></td>
                      <td className="muted">{lookups.label('payment-types', r.type_id)}</td>
                      <td style={{ textAlign: 'end', fontWeight: 600 }}><bdi>{money(r.amount, r.currency)}</bdi></td>
                      <td className="muted ltr">{clock(lang, r.created_at)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
            {data.today.totals.length > 0 && (
              <div className="row small" style={{ gap: 16, padding: '9px 16px', borderTop: '1px solid var(--line-2)', background: 'var(--soft)' }}>
                <span className="grow">{d('todayTotal')} · {d('payments', { n: number(data.today.totals.reduce((n, c) => n + c.count, 0)) })}</span>
                {data.today.totals.map((c) => <b key={c.currency}><bdi>{money(c.total, c.currency)}</bdi></b>)}
              </div>
            )}
          </section>
        )}
      </div>

      {data?.activity && (
        <section className="card">
          <div className="card-head">
            <Icon name="clock" className="c-gray" />
            <span className="grow">{d('activity')}</span>
            <button type="button" className="link-btn small" onClick={() => open('/admin')}>{d('seeAll')}</button>
          </div>
          {activity.length === 0 && <div className="empty">{d('noActivity')}</div>}
          {activity.map((a) => {
            const w = activityWords(lang, a.action, a.subject_type);
            return (
              <div key={a.id} className="act-row">
                <Avatar name={a.user_name} />
                <span className="grow">
                  <b>{a.user_name}</b> {w.verb} <span className="muted">·</span> {w.noun}{a.subject_label ? <> <b className="act-subject"><bdi>{a.subject_label}</bdi></b></> : a.subject_id ? <span className="ltr"> #{a.subject_id}</span> : null}
                </span>
                <span className="muted small ltr">{clock(lang, a.created_at)}</span>
              </div>
            );
          })}
        </section>
      )}
    </div>
  );
}

function Kpi({ icon, tone, label, value, sub, change, onClick }: { icon: IconName; tone: string; label: string; value: ReactNode; sub?: ReactNode; change?: number | null; onClick?: () => void }) {
  return (
    <button type="button" className="kpi card" onClick={onClick}>
      <span className="row" style={{ gap: 8 }}>
        <span className={`kpi-ico t-${tone}`}><Icon name={icon} size={15} /></span>
        <span className="kpi-label grow">{label}</span>
      </span>
      <span className="row" style={{ gap: 8, alignItems: 'baseline' }}>
        <span className="kpi-value">{value}</span>
        {change != null && <span className={`kpi-delta ${change >= 0 ? 'up' : 'down'}`}>{change >= 0 ? '▲' : '▼'} {Math.abs(change)}%</span>}
      </span>
      {sub && <span className="kpi-sub">{sub}</span>}
    </button>
  );
}

/** Bars for 12 months; the current month in the accent colour. Values in one currency only. */
function IncomeChart({ months, currency, lang, number }: { months: ({ month: string } & Money)[]; currency: 'IQD' | 'USD'; lang: Lang; number: (n: number) => string }) {
  const [w, setW] = useState(760);
  const [el, setEl] = useState<HTMLDivElement | null>(null);
  useEffect(() => {
    if (!el) return;
    const ro = new ResizeObserver(() => setW(el.clientWidth));
    ro.observe(el);
    return () => ro.disconnect();
  }, [el]);
  const values = months.map((m) => Number(m[currency]));
  const max = niceMax(Math.max(1, ...values));
  const h = 210, top = 10, bottom = 34, side = 52;
  const plotW = Math.max(100, w - side - 10), plotH = h - top - bottom;
  const slot = plotW / Math.max(1, months.length);
  const barW = Math.min(34, slot * 0.58);
  const short = (v: number) => (v >= 1e6 ? `${+(v / 1e6).toFixed(1)}M` : v >= 1e3 ? `${+(v / 1e3).toFixed(0)}K` : String(v));
  const rtl = lang === 'ku';
  // In Kurdish the months run right to left, like the text.
  const xAt = (i: number) => (rtl ? side + plotW - (i + 1) * slot : side + i * slot) + (slot - barW) / 2;
  return (
    <div ref={setEl} style={{ padding: '6px 12px 4px' }}>
      <svg width={w} height={h} role="img" aria-label="income chart" style={{ display: 'block' }}>
        {[0, 0.25, 0.5, 0.75, 1].map((f) => {
          const y = top + plotH - f * plotH;
          return (
            <g key={f}>
              <line x1={side} x2={side + plotW} y1={y} y2={y} stroke="var(--line-2)" strokeDasharray={f === 0 ? undefined : '3 3'} />
              <text x={side - 8} y={y + 4} textAnchor="end" fontSize="10.5" fill="var(--muted)" direction="ltr">{short(max * f)}</text>
            </g>
          );
        })}
        {months.map((m, i) => {
          const v = values[i];
          const bh = (v / max) * plotH;
          const last = i === months.length - 1;
          return (
            <g key={m.month}>
              <rect x={xAt(i)} y={top + plotH - bh} width={barW} height={Math.max(bh, v > 0 ? 2 : 0)} rx={3} fill={last ? '#0b5cad' : '#a9c6e8'}>
                <title>{`${monthName(lang, m.month)} ${m.month.slice(0, 4)}: ${number(Math.round(v))} ${currency}`}</title>
              </rect>
              <text x={xAt(i) + barW / 2} y={h - bottom + 16} textAnchor="middle" fontSize="10.5" fill={last ? 'var(--text)' : 'var(--muted)'} fontWeight={last ? 700 : 400}>
                {monthName(lang, m.month)}
              </text>
              {m.month.endsWith('-01') && <text x={xAt(i) + barW / 2} y={h - bottom + 29} textAnchor="middle" fontSize="9.5" fill="var(--muted)">{m.month.slice(0, 4)}</text>}
            </g>
          );
        })}
      </svg>
    </div>
  );
}

/** A round top for the chart, so the four grid lines fall on round numbers. */
function niceMax(v: number) {
  const step = v / 4;
  const p = 10 ** Math.floor(Math.log10(step));
  for (const m of [1, 1.5, 2, 2.5, 3, 4, 5, 6, 8, 10]) if (m * p >= step) return m * p * 4;
  return 40 * p;
}
