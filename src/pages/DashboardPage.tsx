import { useEffect, useState, type ReactNode } from 'react';
import { useQuery } from '@tanstack/react-query';
import { api, type Single } from '../lib/api';
import { useAuth } from '../lib/auth';
import { useI18n, type Lang } from '../lib/i18n';
import { usePayments } from './payments/PaymentDialog';
import { useFees } from './fees/EngineerFees';
import { useLookups } from '../lib/lookups';
import { useDocs, useDocument } from '../shell/docs';
import { useEngineerDialog } from './engineers/EngineerDialog';
import { useBureauDialog } from './bureaus/BureauDialog';
import { Ribbon, RibbonButton, RibbonColumn, RibbonGroup, RibbonSmall } from '../shell/ribbon';
import { Button, Checkbox, Segmented } from '../ui/controls';
import { Menu, useMenu, useToast, type MenuItem } from '../ui/popups';
import { copyText } from '../lib/clipboard';
import { openFiltered } from '../lib/listFilter';
import { saveBinary } from '../lib/files';
import { buildXlsx } from '../lib/xlsx';
import { WIDGET, WIDGETS, WIDTHS, useDashLayout, type WidgetGroup, type WidgetId } from './dashboard/layout';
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
  fees?: { owing: number; owed: string };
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
  const fees = useFees();
  const { t, number, lang } = useI18n();
  const d = dashText(lang);
  const { user, can } = useAuth();
  const { open } = useDocs();
  const openEngineer = useEngineerDialog();
  const openBureau = useBureauDialog();
  const lookups = useLookups();
  const toast = useToast();
  const menu = useMenu();
  useDocument(t('dashboard'), 'home');
  const L = useDashLayout(user?.id);
  const { layout } = L;
  const [series, setSeries] = useState<'engineers' | 'bureaus'>('engineers');
  const [customize, setCustomize] = useState(false);
  const [dragging, setDragging] = useState<WidgetId | null>(null);
  const [dropOn, setDropOn] = useState<WidgetId | null>(null);

  // Only what is shown and open is asked from the server.
  const visible = layout.order.filter((id) => !layout.hidden.includes(id));
  const loading = visible.filter((id) => !layout.collapsed.includes(id));
  const parts = [...new Set(loading.flatMap((id) => PART[id]))].sort().join(',');

  // Refreshes itself every 5 minutes (and when the connection comes back).
  const dash = useQuery({
    queryKey: ['dashboard', parts, layout.branch],
    queryFn: () => api.get<Single<DashboardData>>('/dashboard', { parts, ...(layout.branch ? { branch_id: layout.branch } : {}) }).then((r) => r.data),
    refetchInterval: 5 * 60_000,
    placeholderData: (prev) => prev,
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
  const money = (v: string | number) => `${number(Math.round(Number(v)))} IQD`;
  // A bar opens its list already filtered (and narrowed to the dashboard's branch).
  const withBranch = (f: Record<string, string>) => (layout.branch ? { branch: String(layout.branch), ...f } : f);
  const engineersOf = (f: Record<string, string>) => () => openFiltered(open, 'engineers', withBranch(f));
  const bureausOf = (f: Record<string, string>) => () => openFiltered(open, 'bureaus', withBranch(f));

  const attention: { icon: IconName; tone: string; count: string; text: string; go: () => void }[] = [];
  if (data?.license_days_left != null && data.license_days_left <= 30) attention.push({ icon: 'key', tone: 'red', count: '!', text: d('licenseSoon', { n: number(data.license_days_left) }), go: () => open('/admin/license') });
  if (data?.computers_waiting) attention.push({ icon: 'monitor', tone: 'amber', count: number(data.computers_waiting), text: d('pcsWaiting'), go: () => open('/admin/computers') });
  if (b && !b.subs_opened) attention.push({ icon: 'calendar', tone: 'blue', count: '!', text: d('subsNotOpened', { year }), go: () => open('/bureaus') });
  if (b?.unpaid_subs) attention.push({ icon: 'calendar', tone: 'red', count: number(b.unpaid_subs), text: d('unpaidSubs', { year }), go: () => open('/bureaus') });
  if (b?.missing_head) attention.push({ icon: 'crown', tone: 'amber', count: number(b.missing_head), text: d('missingHead'), go: () => open('/bureaus') });
  const noRank = e?.by_rank.find((r) => r.id == null)?.count ?? 0;
  if (noRank) attention.push({ icon: 'star', tone: 'amber', count: number(noRank), text: d('noRank'), go: () => open('/engineers') });
  if (b?.owner_not_linked) attention.push({ icon: 'link', tone: 'amber', count: number(b.owner_not_linked), text: d('ownersNotLinked'), go: () => open('/bureaus') });
  const activity = (data?.activity ?? []).filter((a) => a.user_name && !QUIET_ACTIONS.has(a.action)).slice(0, 8);
  const canPay = can('payments.engineers.create') || can('payments.bureaus.create');

  // Fields: the 7 largest, the rest folded into "Other".
  const fields = [...(e?.by_field ?? [])].sort((x, y) => y.count - x.count);
  const fieldRows: BarRow[] = fields.slice(0, 7).map((r) => ({ label: name('fields', r.id), count: r.count, go: r.id == null ? undefined : engineersOf({ field: String(r.id) }) }));
  const fieldRest = fields.slice(7).reduce((n, r) => n + r.count, 0);
  if (fieldRest) fieldRows.push({ label: d('other'), count: fieldRest, muted: true });
  const ageLabel = (a: { from: number | null; to: number | null }) => (a.from == null ? d('under', { n: number(a.to! + 1) }) : a.to == null ? d('over', { n: number(a.from) }) : d('years', { a: number(a.from), b: number(a.to) }));
  const statusTone = (id: number | null) => STATUS_TONE[(lookups.list('bureau-statuses').find((s) => s.id === id)?.name_en ?? '').toLowerCase()] ?? GREY;

  const rankRows: BarRow[] = (e?.by_rank ?? []).map((r) => ({ label: name('engineer-ranks', r.id), count: r.count, muted: r.id == null, go: r.id == null ? undefined : engineersOf({ rank: String(r.id) }) }));
  const ageRows: BarRow[] = (e?.by_age ?? []).map((a) => ({ label: ageLabel(a), count: a.count }));
  const workParts = (e?.by_work_type ?? []).map((r, i) => ({ label: name('work-types', r.id), count: r.count, color: r.id == null ? GREY : CAT[i % CAT.length] }));
  const genderParts = e ? [
    { label: d('male'), count: e.by_gender.male, color: CAT[0] },
    { label: d('female'), count: e.by_gender.female, color: CAT[1] },
    ...(e.by_gender.unknown ? [{ label: d('notSet'), count: e.by_gender.unknown, color: GREY }] : []),
  ] : [];
  const typeParts = (b?.by_type ?? []).map((r, i) => ({ label: name('bureau-types', r.id), count: r.count, sub: d('active', { n: number(r.active) }), color: r.id == null ? GREY : CAT[i % CAT.length] }));
  const statusRows: BarRow[] = (b?.by_status ?? []).map((r) => ({ label: name('bureau-statuses', r.id), count: r.count, color: statusTone(r.id), go: r.id == null ? undefined : bureausOf({ status: String(r.id) }) }));
  const fieldCountRows: BarRow[] = (b?.by_field_count ?? []).map((r) => ({ label: r.n === 1 ? d('oneField') : d('fieldsN', { n: r.n >= 4 ? `${number(4)}+` : number(r.n) }), count: r.count, color: '#6941c6' }));
  const branchRows: BarRow[] = (b?.by_branch ?? []).map((r) => ({ label: name('branches', r.id), count: r.count, color: '#6941c6', muted: r.id == null, go: r.id == null ? undefined : bureausOf({ branch: String(r.id) }) }));
  const months = series === 'bureaus' && b ? b.months : e?.months ?? [];

  /** Every widget: its body, and its numbers as a table (for "As table", Copy and Excel). */
  const tableOf = (rows: { label: string; count: number }[]): Table => {
    const sum = rows.reduce((n, r) => n + r.count, 0) || 1;
    return { head: [d('label'), d('count'), d('share')], rows: rows.map((r) => [r.label, r.count, `${Math.round((r.count / sum) * 100)}%`]) };
  };
  const W: Record<WidgetId, { ready: boolean; body: () => ReactNode; table?: () => Table; extra?: ReactNode }> = {
    tiles: {
      ready: !!(e || b || data?.projects),
      body: () => (
        <div className="kpis">
          {e && <Kpi icon="users" tone="blue" label={d('activeEngineers')} value={number(e.living)} sub={d('ofTotal', { n: number(e.total) })} onClick={() => open('/engineers')} />}
          {e && <Kpi icon="userplus" tone="blue" label={d('newEngineersYear', { year })} value={number(e.new_this_year)} change={delta(e.new_this_year, e.new_last_year)} sub={<>{d('lastYear', { n: number(e.new_last_year) })} · {d('thisMonthN', { n: number(e.new_this_month) })}</>} onClick={() => open('/engineers')} />}
          {e && <Kpi icon="group" tone="blue" label={d('inBureaus')} value={number(e.in_bureaus)} sub={d('ofActive', { p: number(pct(e.in_bureaus, e.living)) })} onClick={() => open('/engineers')} />}
          {b && <Kpi icon="building" tone="violet" label={d('activeBureaus')} value={number(b.active)} sub={d('ofTotal', { n: number(b.total) })} onClick={() => open('/bureaus')} />}
          {b && <Kpi icon="plus" tone="violet" label={d('newBureausYear', { year })} value={number(b.new_this_year)} change={delta(b.new_this_year, b.new_last_year)} sub={d('lastYear', { n: number(b.new_last_year) })} onClick={() => open('/bureaus')} />}
          {data?.projects && <Kpi icon="project" tone="amber" label={d('projects')} value={number(data.projects.active)} sub={d('newThisYear', { n: number(data.projects.new_this_year) })} onClick={() => open('/projects')} />}
        </div>
      ),
    },
    regs: {
      ready: !!e,
      extra: b && <Segmented value={series} onValue={setSeries} options={[{ value: 'engineers', label: d('engineers') }, { value: 'bureaus', label: d('bureaus') }]} />,
      body: () => <MonthBars months={months} color={series === 'bureaus' ? '#6941c6' : '#0b5cad'} lang={lang} number={number} />,
      table: () => ({ head: [d('month'), d('count')], rows: months.map((m) => [`${monthName(lang, m.month)} ${m.month.slice(0, 4)}`, m.count]) }),
    },
    rank: { ready: !!e, body: () => <HBars rows={rankRows} number={number} empty={d('noData')} hint={d('clickOpens')} />, table: () => tableOf(rankRows) },
    field: { ready: !!e, body: () => <HBars rows={fieldRows} number={number} empty={d('noData')} hint={d('clickOpens')} />, table: () => tableOf(fieldRows) },
    workGender: {
      ready: !!e,
      body: () => (
        <div className="col" style={{ padding: '10px 16px 14px', gap: 14 }}>
          <Donut parts={workParts} number={number} total={d('total')} />
          <Split parts={genderParts} number={number} />
        </div>
      ),
      table: () => { const a = tableOf(workParts), g = tableOf(genderParts); return { head: a.head, rows: [...a.rows, ['', '', ''], ...g.rows] }; },
    },
    age: { ready: !!e, body: () => <HBars rows={ageRows} number={number} empty={d('noData')} />, table: () => tableOf(ageRows) },
    bureauType: { ready: !!b, body: () => <div style={{ padding: '10px 16px 14px' }}><Donut parts={typeParts} number={number} total={d('total')} /></div>, table: () => tableOf(typeParts) },
    bureauStatus: { ready: !!b, body: () => <HBars rows={statusRows} number={number} empty={d('noData')} hint={d('clickOpens')} />, table: () => tableOf(statusRows) },
    bureauFields: { ready: !!b, body: () => <HBars rows={fieldCountRows} number={number} empty={d('noData')} />, table: () => tableOf(fieldCountRows) },
    bureauBranch: { ready: !!b, body: () => <HBars rows={branchRows} number={number} empty={d('noData')} hint={d('clickOpens')} />, table: () => tableOf(branchRows) },
    owing: {
      ready: !!data?.fees,
      body: () => data?.fees && (
        <div className="row" style={{ padding: '14px 16px', gap: 14 }}>
          <span className="todo-ico t-red" style={{ width: 40, height: 40 }}><Icon name="money" size={20} /></span>
          <div className="col grow" style={{ gap: 2 }}>
            <span><b className="kpi-value">{number(data.fees.owing)}</b> <span className="muted">{d('owingSub')}</span></span>
            <span className="muted small"><bdi>{d('owed', { amount: money(data.fees.owed) })}</bdi></span>
          </div>
          <Button size="sm" onClick={() => fees.owing()}>{d('owingList')}</Button>
        </div>
      ),
    },
    attention: {
      ready: !!data,
      body: () => (
        <>
          {attention.length === 0 && <div className="row" style={{ gap: 10, padding: '18px 16px', color: 'var(--c-green)' }}><Icon name="check" />{d('allClear')}</div>}
          {attention.map((a, i) => (
            <div key={i} className="todo-row">
              <span className={`todo-ico t-${a.tone}`}><Icon name={a.icon} size={16} /></span>
              <span className="grow"><b className="todo-n">{a.count}</b> {a.text}</span>
              <Button size="sm" onClick={a.go}>{d('open')}</Button>
            </div>
          ))}
        </>
      ),
      extra: attention.length > 0 && <span className="count-pill">{number(attention.length)}</span>,
    },
    activity: {
      ready: !!data?.activity,
      extra: <button type="button" className="link-btn small" onClick={() => open('/admin')}>{d('seeAll')}</button>,
      body: () => (
        <>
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
        </>
      ),
    },
  };
  // A widget the user may not see (its part is left out by the server) is not offered at all.
  const allowed = (id: WidgetId) => PART[id].some((p) => can(PART_PERM[p]));

  const copyTable = async (id: WidgetId) => {
    const tb = W[id].table?.();
    if (!tb) return;
    await copyText([tb.head, ...tb.rows].map((r) => r.join('\t')).join('\n'));
    toast(d('copied'));
  };
  const excel = (id: WidgetId) => {
    const tb = W[id].table?.();
    if (!tb) return;
    const title = d(WIDGET[id].title);
    void saveBinary(`${title}.xlsx`, 'Excel', 'xlsx', buildXlsx([{ name: title.slice(0, 31), header: tb.head, rows: tb.rows, rtl: lang === 'ku' }]));
  };
  const resize = (id: WidgetId, dir: -1 | 1) => {
    const i = WIDTHS.indexOf(L.colsOf(id));
    const next = WIDTHS[Math.max(0, Math.min(WIDTHS.length - 1, i + dir))];
    L.setCols(id, next);
  };
  const widgetMenu = (id: WidgetId, x: number, y: number) => {
    const def = WIDGET[id];
    const collapsed = layout.collapsed.includes(id);
    const asTable = layout.table.includes(id);
    const items: MenuItem[] = [
      { label: d('refresh'), icon: 'refresh', onSelect: () => void dash.refetch() },
      { label: collapsed ? d('expand') : d('collapse'), icon: 'chevd', tone: 'gray', onSelect: () => L.setCollapsed(id) },
    ];
    if (def.table) {
      items.push({ label: asTable ? d('asChart') : d('asTable'), icon: asTable ? 'chart' : 'list', onSelect: () => L.setTable(id) });
      items.push({ separator: true });
      items.push({ label: d('copy'), icon: 'copy', tone: 'gray', onSelect: () => void copyTable(id) });
      items.push({ label: d('excel'), icon: 'excel', tone: 'green', onSelect: () => excel(id) });
    }
    items.push({ separator: true });
    items.push({ label: d('moveUp'), icon: 'promote', tone: 'gray', onSelect: () => L.step(id, -1), disabled: visible.indexOf(id) <= 0 });
    items.push({ label: d('moveDown'), icon: 'demote', tone: 'gray', onSelect: () => L.step(id, 1), disabled: visible.indexOf(id) >= visible.length - 1 });
    if (!def.fixedWidth) {
      items.push({ label: d('wider'), icon: 'fitwidth', tone: 'gray', onSelect: () => resize(id, 1), disabled: L.colsOf(id) === 12 });
      items.push({ label: d('narrower'), icon: 'columns', tone: 'gray', onSelect: () => resize(id, -1), disabled: L.colsOf(id) === 3 });
    }
    items.push({ separator: true });
    items.push({ label: d('hide'), icon: 'eye', tone: 'gray', onSelect: () => L.setHidden(id, true) });
    menu.open({ x, y, head: d(def.title), items });
  };

  const shown = visible.filter(allowed);
  const hiddenCount = WIDGETS.filter((w) => allowed(w.id) && layout.hidden.includes(w.id)).length;
  const groups: WidgetGroup[] = ['general', 'engineers', 'bureaus'];
  const groupName = { general: d('gGeneral'), engineers: d('engineers'), bureaus: d('bureaus') };

  return (
    <div className="dash-wrap">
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
          <RibbonButton icon="grid" tone="violet" label={d('customize')} pressed={customize} onClick={() => setCustomize((v) => !v)} />
        </RibbonGroup>
      </Ribbon>

      <div className={`dash${customize ? ' customizing' : ''}`}>
        <header className="dash-head">
          <div className="col grow" style={{ gap: 2 }}>
            <h1>{greet}{lang === 'ku' ? '، ' : ', '}{user?.name}</h1>
            <span className="muted">{longDate(lang, new Date())}</span>
          </div>
          <span className="row" style={{ gap: 6 }}>
            <Icon name="home" size={14} className="muted" />
            <select className="input dash-branch" value={layout.branch ?? ''} onChange={(ev) => L.setBranch(ev.target.value ? Number(ev.target.value) : null)} aria-label={t('branch')}>
              <option value="">{d('allBranches')}</option>
              {lookups.options('branches').map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
            </select>
          </span>
          {data && <span className="muted small">{d('updated', { time: clock(lang, data.generated_at) })}</span>}
          <button type="button" className="icon-btn" title={d('refresh')} aria-label={d('refresh')} onClick={() => void dash.refetch()}>
            <Icon name="refresh" size={16} className={dash.isFetching ? 'spin' : ''} />
          </button>
        </header>

        <div className="wgrid" onDragOver={(ev) => dragging && ev.preventDefault()} onDrop={() => { if (dragging) L.move(dragging, dropOn); setDragging(null); setDropOn(null); }}>
          {shown.map((id) => {
            const def = WIDGET[id];
            const w = W[id];
            const collapsed = layout.collapsed.includes(id);
            const asTable = def.table && layout.table.includes(id);
            const cls = ['card', 'widget', collapsed && 'collapsed', dragging === id && 'dragging', dropOn === id && dragging !== id && 'drop-before', id === 'tiles' && 'bare'].filter(Boolean).join(' ');
            return (
              <section key={id} className={cls} style={{ gridColumn: `span ${L.colsOf(id)}` }}
                onContextMenu={(ev) => { if ((ev.target as HTMLElement).closest('.whead')) { ev.preventDefault(); widgetMenu(id, ev.clientX, ev.clientY); } }}
                onDragOver={(ev) => { if (dragging) { ev.preventDefault(); setDropOn(id); } }}>
                <div className="card-head whead" draggable={customize} onDragStart={(ev) => { ev.dataTransfer.effectAllowed = 'move'; setDragging(id); }} onDragEnd={() => { setDragging(null); setDropOn(null); }}
                  onDoubleClick={() => !customize && L.setCollapsed(id)}>
                  {customize && <Icon name="menu" size={14} className="muted grip" />}
                  <Icon name={def.icon} className={`c-${def.tone}`} />
                  <span className="grow ellipsis">{d(def.title)}{def.slow && customize && <span className="muted small"> · {d('slower')}</span>}</span>
                  {!collapsed && !customize && w.extra}
                  {customize && !def.fixedWidth && (
                    <span className="row wsize" style={{ gap: 4 }}>
                      <button type="button" className="wsize-btn" title={d('narrower')} disabled={L.colsOf(id) === 3} onClick={() => resize(id, -1)}>−</button>
                      <span className="muted small">{d('width')}</span>
                      <button type="button" className="wsize-btn" title={d('wider')} disabled={L.colsOf(id) === 12} onClick={() => resize(id, 1)}>+</button>
                    </span>
                  )}
                  {customize
                    ? <button type="button" className="icon-btn" title={d('hide')} onClick={() => L.setHidden(id, true)}><Icon name="x" size={14} /></button>
                    : <button type="button" className="icon-btn" title={d('widgets')} onClick={(ev) => { const r = ev.currentTarget.getBoundingClientRect(); widgetMenu(id, lang === 'ku' ? r.left : r.right, r.bottom + 2); }}><Icon name="menu" size={14} /></button>}
                  <button type="button" className={`icon-btn wtoggle${collapsed ? ' closed' : ''}`} title={collapsed ? d('expand') : d('collapse')} aria-expanded={!collapsed} onClick={() => L.setCollapsed(id)}>
                    <Icon name="chevd" size={14} />
                  </button>
                </div>
                {!collapsed && (w.ready
                  ? (asTable && w.table ? <WidgetTable table={w.table()} number={number} /> : w.body())
                  : <div className="wskeleton" />)}
              </section>
            );
          })}
          {dragging && <div className="wdrop-end" style={{ gridColumn: 'span 12' }} onDragOver={(ev) => { ev.preventDefault(); setDropOn(null); }} />}
        </div>
      </div>

      {customize && (
        <aside className="dash-pane">
          <div className="dash-pane-head"><Icon name="grid" className="c-violet" /><b className="grow">{d('widgets')}</b></div>
          <p className="muted small" style={{ margin: '0 14px 8px' }}>{d('widgetsHint')}</p>
          <div className="col" style={{ overflow: 'auto', flex: 1, padding: '0 14px' }}>
            {groups.map((g) => (
              <div key={g} className="col" style={{ gap: 6, marginBottom: 12 }}>
                <span className="dash-pane-group">{groupName[g]}</span>
                {WIDGETS.filter((w) => w.group === g && allowed(w.id)).map((w) => (
                  <Checkbox key={w.id} checked={!layout.hidden.includes(w.id)} onValue={(v) => L.setHidden(w.id, !v)}
                    label={<span className="row" style={{ gap: 6 }}><Icon name={w.icon} size={14} className={`c-${w.tone}`} />{d(w.title)}{w.slow && <span className="muted small">· {d('slower')}</span>}</span>} />
                ))}
              </div>
            ))}
          </div>
          <div className="dash-pane-foot">
            {hiddenCount > 0 && <span className="muted small grow">{d('hiddenN', { n: number(hiddenCount) })}</span>}
            <Button size="sm" onClick={() => L.reset()}>{d('reset')}</Button>
            <Button size="sm" variant="primary" onClick={() => setCustomize(false)}>{d('done')}</Button>
          </div>
        </aside>
      )}
      <Menu state={menu.state} onClose={menu.close} />
    </div>
  );
}

type Table = { head: string[]; rows: (string | number)[][] };
type BarRow = { label: string; count: number; color?: string; muted?: boolean; go?: () => void };

/** Which parts of GET /dashboard each widget needs, and who may see each part. */
const PART: Record<WidgetId, string[]> = {
  tiles: ['engineers', 'bureaus', 'projects'], regs: ['engineers', 'bureaus'], rank: ['engineers'], field: ['engineers'], workGender: ['engineers'], age: ['engineers'],
  bureauType: ['bureaus'], bureauStatus: ['bureaus'], bureauFields: ['bureaus'], bureauBranch: ['bureaus'],
  owing: ['fees'], attention: ['engineers', 'bureaus', 'license'], activity: ['activity'],
};
const PART_PERM: Record<string, string> = {
  engineers: 'engineers.view', bureaus: 'bureaus.view', projects: 'supervision.view', fees: 'payments.engineers.view', license: 'license.view', activity: 'activity.view',
};

/** A widget's numbers as a plain table ("As table"). */
function WidgetTable({ table, number }: { table: Table; number: (n: number) => string }) {
  return (
    <table className="mini-table">
      <thead><tr>{table.head.map((h, i) => <th key={i} style={i ? { textAlign: 'end' } : undefined}>{h}</th>)}</tr></thead>
      <tbody>
        {table.rows.map((r, i) => (
          <tr key={i}>{r.map((c, j) => <td key={j} style={j ? { textAlign: 'end' } : undefined}>{typeof c === 'number' ? number(c) : c}</td>)}</tr>
        ))}
      </tbody>
    </table>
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

/** Horizontal bars, one row per entry. One hue: length carries the count. A row with `go` opens its list. */
function HBars({ rows, number, empty, hint }: { rows: BarRow[]; number: (n: number) => string; empty: string; hint?: string }) {
  const max = Math.max(1, ...rows.map((r) => r.count));
  const sum = rows.reduce((n, r) => n + r.count, 0);
  if (!rows.length || !sum) return <div className="empty">{empty}</div>;
  return (
    <div className="hbars">
      {rows.map((r, i) => (
        <button type="button" key={i} className={`hbar${r.go ? '' : ' static'}`} onClick={r.go} title={`${r.label}: ${number(r.count)}${r.go && hint ? `\n${hint}` : ''}`}>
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
