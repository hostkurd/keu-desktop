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
 * The home screen (Khalat, 2026-12-15: "more professional", about engineers
 * and bureaus, not money). Everything comes from one request, GET /dashboard,
 * which leaves out what the user may not see.
 */
type Count = { id: number | null; count: number };
type Month = { month: string; count: number };
type ActivityRow = { id: number; user_name: string | null; action: string; subject_type: string | null; subject_id: number | null; subject_label: string | null; created_at: string };
export type DashboardData = {
  generated_at: string;
  engineers?: {
    living: number; total: number; new_this_year: number; new_last_year: number; new_this_month: number; in_bureaus: number;
    months: Month[]; by_rank: Count[]; by_field: Count[]; by_work_type: Count[];
    by_gender: { male: number; female: number; unknown: number };
    by_age: { from: number | null; to: number | null; count: number }[];
  };
  fees?: { owing: number };
  bureaus?: {
    active: number; total: number; new_this_year: number; new_last_year: number; months: Month[];
    by_type: (Count & { active: number })[]; by_status: Count[]; by_field_count: { n: number; count: number }[]; by_branch: Count[];
    owner_not_linked: number; missing_head: number; subs_year: number; subs_opened: boolean; unpaid_subs: number;
  };
  projects?: { active: number; total: number; new_this_year: number };
  computers_waiting?: number;
  license_days_left?: number | null;
  activity?: ActivityRow[];
};

/** Categorical colours, always in this order (checked for colour-blind readers). */
const CAT = ['#0b5cad', '#c2410c', '#6941c6'];
const GREY = '#98a2b3';
/** Bureau status by meaning, so "Active" is always green whatever its id. */
const STATUS_TONE: Record<string, string> = { active: '#1f7a3a', suspended: '#b54708', closed: '#667085', cancelled: '#b42318' };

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
  const [series, setSeries] = useState<'engineers' | 'bureaus'>('engineers');

  // Refreshes itself every 5 minutes (and when the connection comes back).
  const dash = useQuery({
    queryKey: ['dashboard'],
    queryFn: () => api.get<Single<DashboardData>>('/dashboard').then((r) => r.data),
    refetchInterval: 5 * 60_000,
  });
  const data = dash.data;
  const e = data?.engineers;
  const b = data?.bureaus;
  const year = new Date().getFullYear();
  const hour = new Date().getHours();
  const greet = hour < 12 ? t('goodMorning') : hour < 17 ? t('goodDay') : t('goodEvening');
  const pct = (n: number, of: number) => (of ? Math.round((n / of) * 100) : 0);
  const delta = (now?: number, before?: number) => (now === undefined || !before ? null : Math.round(((now - before) / before) * 100));
  const name = (type: Parameters<typeof lookups.label>[0], id: number | null) => (id == null ? d('notSet') : lookups.label(type, id));

  const attention: { icon: IconName; tone: string; count: string; text: string; go: () => void }[] = [];
  if (data?.license_days_left != null && data.license_days_left <= 30) attention.push({ icon: 'key', tone: 'red', count: '!', text: d('licenseSoon', { n: number(data.license_days_left) }), go: () => open('/admin/license') });
  if (data?.computers_waiting) attention.push({ icon: 'monitor', tone: 'amber', count: number(data.computers_waiting), text: d('pcsWaiting'), go: () => open('/admin/computers') });
  if (b && !b.subs_opened) attention.push({ icon: 'calendar', tone: 'blue', count: '!', text: d('subsNotOpened', { year }), go: () => open('/bureaus') });
  if (b?.unpaid_subs) attention.push({ icon: 'calendar', tone: 'red', count: number(b.unpaid_subs), text: d('unpaidSubs', { year }), go: () => open('/bureaus') });
  if (b?.missing_head) attention.push({ icon: 'crown', tone: 'amber', count: number(b.missing_head), text: d('missingHead'), go: () => open('/bureaus') });
  if (data?.fees?.owing) attention.push({ icon: 'money', tone: 'red', count: number(data.fees.owing), text: d('owingFees'), go: () => open('/engineers') });
  const noRank = e?.by_rank.find((r) => r.id == null)?.count ?? 0;
  if (noRank) attention.push({ icon: 'star', tone: 'amber', count: number(noRank), text: d('noRank'), go: () => open('/engineers') });
  if (b?.owner_not_linked) attention.push({ icon: 'link', tone: 'amber', count: number(b.owner_not_linked), text: d('ownersNotLinked'), go: () => open('/bureaus') });
  const activity = (data?.activity ?? []).filter((a) => a.user_name && !QUIET_ACTIONS.has(a.action)).slice(0, 8);
  const canPay = can('payments.engineers.create') || can('payments.bureaus.create');

  // Fields: the 7 largest, the rest folded into "Other".
  const fields = [...(e?.by_field ?? [])].sort((x, y) => y.count - x.count);
  const fieldRows = fields.slice(0, 7).map((r) => ({ label: name('fields', r.id), count: r.count }));
  const fieldRest = fields.slice(7).reduce((n, r) => n + r.count, 0);
  if (fieldRest) fieldRows.push({ label: d('other'), count: fieldRest, muted: true } as { label: string; count: number });
  const ageLabel = (a: { from: number | null; to: number | null }) => (a.from == null ? d('under', { n: number(a.to! + 1) }) : a.to == null ? d('over', { n: number(a.from) }) : d('years', { a: number(a.from), b: number(a.to) }));
  const statusTone = (id: number | null) => STATUS_TONE[(lookups.list('bureau-statuses').find((s) => s.id === id)?.name_en ?? '').toLowerCase()] ?? GREY;

  return (
    <div className="dash">
      <Ribbon>
        <RibbonGroup label={t('new')}>
          <RibbonButton icon="userplus" label={t('rbEngineer')} onClick={() => openEngineer('new')} disabled={!can('engineers.create')} />
          <RibbonButton changes icon="building" tone="violet" label={t('rbBureau')} onClick={() => openBureau('new')} disabled={!can('bureaus.create')} />
          <RibbonButton icon="money" tone="green" label={t('rbPayment')} onClick={() => payments.newPayment()} disabled={!canPay} />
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
          <h1>{greet}{lang === 'ku' ? '، ' : ', '}{user?.name}</h1>
          <span className="muted">{longDate(lang, new Date())}</span>
        </div>
        {data && <span className="muted small">{d('updated', { time: clock(lang, data.generated_at) })}</span>}
        <button type="button" className="icon-btn" title={d('refresh')} aria-label={d('refresh')} onClick={() => void dash.refetch()}>
          <Icon name="refresh" size={16} className={dash.isFetching ? 'spin' : ''} />
        </button>
      </header>

      <div className="kpis">
        {e && <Kpi icon="users" tone="blue" label={d('activeEngineers')} value={number(e.living)} sub={d('ofTotal', { n: number(e.total) })} onClick={() => open('/engineers')} />}
        {e && (
          <Kpi icon="userplus" tone="blue" label={d('newEngineersYear', { year })} value={number(e.new_this_year)} change={delta(e.new_this_year, e.new_last_year)}
            sub={<>{d('lastYear', { n: number(e.new_last_year) })} · {d('thisMonthN', { n: number(e.new_this_month) })}</>} onClick={() => open('/engineers')} />
        )}
        {e && <Kpi icon="group" tone="blue" label={d('inBureaus')} value={number(e.in_bureaus)} sub={d('ofActive', { p: number(pct(e.in_bureaus, e.living)) })} onClick={() => open('/engineers')} />}
        {b && <Kpi icon="building" tone="violet" label={d('activeBureaus')} value={number(b.active)} sub={d('ofTotal', { n: number(b.total) })} onClick={() => open('/bureaus')} />}
        {b && (
          <Kpi icon="plus" tone="violet" label={d('newBureausYear', { year })} value={number(b.new_this_year)} change={delta(b.new_this_year, b.new_last_year)}
            sub={d('lastYear', { n: number(b.new_last_year) })} onClick={() => open('/bureaus')} />
        )}
        {data?.projects && <Kpi icon="project" tone="amber" label={d('projects')} value={number(data.projects.active)} sub={d('newThisYear', { n: number(data.projects.new_this_year) })} onClick={() => open('/projects')} />}
        {!data && Array.from({ length: 6 }, (_, i) => <div key={i} className="kpi card skeleton" />)}
      </div>

      {e && (
        <>
          <h2 className="dash-sec"><Icon name="users" size={15} className="c-blue" />{d('engineers')}</h2>
          <div className="dash-row" style={{ gridTemplateColumns: 'minmax(0, 2fr) minmax(0, 1fr)' }}>
            <section className="card">
              <div className="card-head">
                <Icon name="chart" className="c-blue" />
                <span className="grow">{d('newRegs')}</span>
                {b && <Segmented value={series} onValue={setSeries} options={[{ value: 'engineers', label: d('engineers') }, { value: 'bureaus', label: d('bureaus') }]} />}
              </div>
              <MonthBars months={series === 'bureaus' && b ? b.months : e.months} color={series === 'bureaus' ? '#6941c6' : '#0b5cad'} lang={lang} number={number} />
            </section>
            <section className="card">
              <div className="card-head"><Icon name="star" className="c-blue" /><span className="grow">{d('byRank')}</span></div>
              <HBars rows={e.by_rank.map((r) => ({ label: name('engineer-ranks', r.id), count: r.count, muted: r.id == null }))} number={number} onPick={() => open('/engineers')} empty={d('noData')} />
            </section>
          </div>
          <div className="dash-row" style={{ gridTemplateColumns: 'repeat(3, minmax(0, 1fr))' }}>
            <section className="card">
              <div className="card-head"><Icon name="grad" className="c-blue" /><span className="grow">{d('byField')}</span></div>
              <HBars rows={fieldRows} number={number} onPick={() => open('/engineers')} empty={d('noData')} />
            </section>
            <section className="card">
              <div className="card-head"><Icon name="pie" className="c-blue" /><span className="grow">{d('workGender')}</span></div>
              <div className="col" style={{ padding: '10px 16px 14px', gap: 14 }}>
                <Donut parts={e.by_work_type.map((r, i) => ({ label: name('work-types', r.id), count: r.count, color: r.id == null ? GREY : CAT[i % CAT.length] }))} number={number} total={d('total')} />
                <Split parts={[
                  { label: d('male'), count: e.by_gender.male, color: CAT[0] },
                  { label: d('female'), count: e.by_gender.female, color: CAT[1] },
                  ...(e.by_gender.unknown ? [{ label: d('notSet'), count: e.by_gender.unknown, color: GREY }] : []),
                ]} number={number} />
              </div>
            </section>
            <section className="card">
              <div className="card-head"><Icon name="calendar" className="c-blue" /><span className="grow">{d('byAge')}</span></div>
              <HBars rows={e.by_age.map((a) => ({ label: ageLabel(a), count: a.count }))} number={number} empty={d('noData')} />
            </section>
          </div>
        </>
      )}

      {b && (
        <>
          <h2 className="dash-sec"><Icon name="building" size={15} className="c-violet" />{d('bureaus')}</h2>
          <div className="dash-row" style={{ gridTemplateColumns: 'minmax(0, 1.25fr) repeat(3, minmax(0, 1fr))' }}>
            <section className="card">
              <div className="card-head"><Icon name="pie" className="c-violet" /><span className="grow">{d('bureauTypes')}</span></div>
              <div style={{ padding: '10px 16px 14px' }}>
                <Donut parts={b.by_type.map((r, i) => ({ label: name('bureau-types', r.id), count: r.count, sub: d('active', { n: number(r.active) }), color: r.id == null ? GREY : CAT[i % CAT.length] }))} number={number} total={d('total')} />
              </div>
            </section>
            <section className="card">
              <div className="card-head"><Icon name="shield" className="c-violet" /><span className="grow">{d('bureauStatus')}</span></div>
              <HBars rows={b.by_status.map((r) => ({ label: name('bureau-statuses', r.id), count: r.count, color: statusTone(r.id) }))} number={number} onPick={() => open('/bureaus')} empty={d('noData')} />
            </section>
            <section className="card">
              <div className="card-head"><Icon name="grid" className="c-violet" /><span className="grow">{d('bureauFields')}</span></div>
              <HBars rows={b.by_field_count.map((r) => ({ label: r.n === 1 ? d('oneField') : r.n >= 4 ? d('fieldsN', { n: `${number(4)}+` }) : d('fieldsN', { n: number(r.n) }), count: r.count, color: '#6941c6' }))} number={number} onPick={() => open('/bureaus')} empty={d('noData')} />
            </section>
            <section className="card">
              <div className="card-head"><Icon name="home" className="c-violet" /><span className="grow">{d('bureauBranch')}</span></div>
              <HBars rows={b.by_branch.map((r) => ({ label: name('branches', r.id), count: r.count, color: '#6941c6', muted: r.id == null }))} number={number} onPick={() => open('/bureaus')} empty={d('noData')} />
            </section>
          </div>
        </>
      )}

      <div className="dash-row" style={{ gridTemplateColumns: data?.activity ? 'minmax(0, 1fr) minmax(0, 1fr)' : 'minmax(0, 1fr)' }}>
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

/** Horizontal bars, one row per entry, largest first is the caller's choice. One hue: length carries the count. */
function HBars({ rows, number, onPick, empty }: { rows: { label: string; count: number; color?: string; muted?: boolean }[]; number: (n: number) => string; onPick?: () => void; empty: string }) {
  const max = Math.max(1, ...rows.map((r) => r.count));
  const sum = rows.reduce((n, r) => n + r.count, 0);
  if (!rows.length || !sum) return <div className="empty">{empty}</div>;
  return (
    <div className="hbars">
      {rows.map((r, i) => (
        <button type="button" key={i} className={`hbar${onPick ? '' : ' static'}`} onClick={onPick} title={`${r.label}: ${number(r.count)}`}>
          <span className={`hbar-label${r.muted ? ' muted' : ''}`}>{r.label}</span>
          <span className="hbar-track"><span style={{ width: `${(r.count / max) * 100}%`, background: r.muted ? GREY : r.color ?? '#0b5cad' }} /></span>
          <b className="hbar-n">{number(r.count)}</b>
          <span className="hbar-p muted">{number(Math.round((r.count / sum) * 100))}%</span>
        </button>
      ))}
    </div>
  );
}

/** A ring for two or three parts, the total in the middle and a legend beside it. */
function Donut({ parts, number, total }: { parts: { label: string; count: number; color: string; sub?: string }[]; number: (n: number) => string; total: string }) {
  const sum = parts.reduce((n, p) => n + p.count, 0);
  const r = 44, c = 2 * Math.PI * r, gap = parts.filter((p) => p.count).length > 1 ? 2 : 0;
  let at = 0;
  return (
    <div className="donut">
      <svg width="116" height="116" viewBox="0 0 116 116" role="img" aria-label={total}>
        <circle cx="58" cy="58" r={r} fill="none" stroke="var(--line-2)" strokeWidth="16" />
        {sum > 0 && parts.map((p, i) => {
          const len = (p.count / sum) * c;
          const el = <circle key={i} cx="58" cy="58" r={r} fill="none" stroke={p.color} strokeWidth="16" strokeDasharray={`${Math.max(0, len - gap)} ${c}`} strokeDashoffset={-at} transform="rotate(-90 58 58)"><title>{`${p.label}: ${number(p.count)}`}</title></circle>;
          at += len;
          return el;
        })}
        <text x="58" y="56" textAnchor="middle" fontSize="18" fontWeight="700" fill="var(--text)">{number(sum)}</text>
        <text x="58" y="73" textAnchor="middle" fontSize="10.5" fill="var(--muted)">{total}</text>
      </svg>
      <div className="col grow" style={{ gap: 8, minWidth: 0 }}>
        {parts.map((p, i) => (
          <div key={i} className="legend-row">
            <span className="dot" style={{ background: p.color, borderRadius: 2 }} />
            <span className="grow ellipsis">{p.label}{p.sub && <span className="sub">{p.sub}</span>}</span>
            <b>{number(p.count)}</b>
            <span className="muted small" style={{ minWidth: 32, textAlign: 'end' }}>{number(sum ? Math.round((p.count / sum) * 100) : 0)}%</span>
          </div>
        ))}
      </div>
    </div>
  );
}

/** One bar split into parts (male/female), labelled under it. */
function Split({ parts, number }: { parts: { label: string; count: number; color: string }[]; number: (n: number) => string }) {
  const sum = parts.reduce((n, p) => n + p.count, 0) || 1;
  return (
    <div className="col" style={{ gap: 7 }}>
      <div className="type-stack" style={{ height: 12 }}>
        {parts.map((p, i) => <span key={i} title={`${p.label}: ${number(p.count)}`} style={{ width: `${(p.count / sum) * 100}%`, background: p.color }} />)}
      </div>
      <div className="row small" style={{ gap: 14, flexWrap: 'wrap' }}>
        {parts.map((p, i) => (
          <span key={i} className="row" style={{ gap: 6 }}>
            <span className="dot" style={{ background: p.color, borderRadius: 2 }} />{p.label} <b>{number(p.count)}</b> <span className="muted">{number(Math.round((p.count / sum) * 100))}%</span>
          </span>
        ))}
      </div>
    </div>
  );
}

/** Bars for 12 months; the current month darker. */
function MonthBars({ months, color, lang, number }: { months: Month[]; color: string; lang: Lang; number: (n: number) => string }) {
  const [w, setW] = useState(760);
  const [el, setEl] = useState<HTMLDivElement | null>(null);
  useEffect(() => {
    if (!el) return;
    const ro = new ResizeObserver(() => setW(el.clientWidth));
    ro.observe(el);
    return () => ro.disconnect();
  }, [el]);
  const values = months.map((m) => m.count);
  const max = niceMax(Math.max(4, ...values));
  const h = 222, top = 18, bottom = 34, side = 40;
  const plotW = Math.max(100, w - side - 10), plotH = h - top - bottom;
  const slot = plotW / Math.max(1, months.length);
  const barW = Math.min(34, slot * 0.58);
  const rtl = lang === 'ku';
  // In Kurdish the months run right to left, like the text.
  const xAt = (i: number) => (rtl ? side + plotW - (i + 1) * slot : side + i * slot) + (slot - barW) / 2;
  return (
    <div ref={setEl} style={{ padding: '6px 12px 4px' }}>
      <svg width={w} height={h} role="img" aria-label="chart" style={{ display: 'block' }}>
        {[0, 0.25, 0.5, 0.75, 1].map((f) => {
          const y = top + plotH - f * plotH;
          return (
            <g key={f}>
              <line x1={side} x2={side + plotW} y1={y} y2={y} stroke="var(--line-2)" strokeDasharray={f === 0 ? undefined : '3 3'} />
              <text x={side - 8} y={y + 4} textAnchor="end" fontSize="10.5" fill="var(--muted)">{number(Math.round(max * f))}</text>
            </g>
          );
        })}
        {months.map((m, i) => {
          const v = values[i];
          const bh = (v / max) * plotH;
          const last = i === months.length - 1;
          return (
            <g key={m.month}>
              <rect x={xAt(i)} y={top + plotH - bh} width={barW} height={Math.max(bh, v > 0 ? 2 : 0)} rx={3} fill={color} opacity={last ? 1 : 0.42}>
                <title>{`${monthName(lang, m.month)} ${m.month.slice(0, 4)}: ${number(v)}`}</title>
              </rect>
              {v > 0 && <text x={xAt(i) + barW / 2} y={top + plotH - bh - 5} textAnchor="middle" fontSize="10" fill="var(--muted)">{number(v)}</text>}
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
