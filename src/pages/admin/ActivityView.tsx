import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { api, type Page, type Query } from '../../lib/api';
import { activityText } from '../../lib/activity';
import { useI18n } from '../../lib/i18n';
import { useSettings } from '../../lib/settings';
import { keys, useShortcut } from '../../shell/docs';
import { Ribbon, RibbonButton, RibbonColumn, RibbonGroup, RibbonSmall } from '../../shell/ribbon';
import { StatusText } from '../../shell/StatusText';
import { Button, DateField, SelectField, Spinner } from '../../ui/controls';
import { DataTable, type Column } from '../../ui/DataTable';
import { Icon, type IconName } from '../../ui/Icon';
import { Avatar, Pager, Pane, PaneTitle, Toolbar } from '../../ui/layout';
import { Menu, useMenu } from '../../ui/popups';
import { useBureauDialog } from '../bureaus/BureauDialog';
import { useEngineerDialog } from '../engineers/EngineerDialog';
import { useProjectDialog } from '../projects/ProjectDialog';
import type { ActivityFocus } from './AdminPage';
import { useAdminText } from './text';
import type { ActivityRow, StaffUser } from './types';
import { shortTime } from './UsersView';
import { KINDS, useStatusKinds, type Kind } from '../bureaus/status/data';

type Period = 'today' | 'week' | 'month' | 'all' | 'custom';
const ACTIONS = ['create', 'update', 'delete', 'void', 'correct', 'link', 'renew', 'status', 'move', 'join', 'login', 'logout'];
const SUBJECTS = ['engineers', 'registrations', 'bureaus', 'bureau_members', 'bureau_subscriptions', 'projects', 'project_works', 'payments', 'documents', 'users', 'roles'];
const ACTION_ICON: Record<string, [IconName, string]> = {
  create: ['plus', 'c-green'], update: ['edit', 'c-blue'], delete: ['trash', 'c-red'], void: ['void', 'c-red'],
  correct: ['edit', 'c-amber'],
  login: ['key', 'c-gray'], logout: ['logout', 'c-gray'], link: ['link', 'c-violet'], renew: ['refresh', 'c-green'],
  status: ['pause', 'c-amber'], move: ['building', 'c-amber'], join: ['link', 'c-violet'], qr_renew: ['qr', 'c-violet'],
  print: ['print', 'c-blue'], register: ['userplus', 'c-green'], reject: ['void', 'c-red'], reopen: ['refresh', 'c-blue'],
};

const pad = (n: number) => String(n).padStart(2, '0');
const day = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
function range(period: Period): { from: string; to: string } {
  const now = new Date();
  if (period === 'today') return { from: day(now), to: day(now) };
  if (period === 'week') { const s = new Date(now); s.setDate(now.getDate() - 6); return { from: day(s), to: day(now) }; }
  if (period === 'month') return { from: `${now.getFullYear()}-${pad(now.getMonth() + 1)}-01`, to: day(now) };
  return { from: '', to: '' };
}

/** Readable names for the columns the log shows most; others show their column name. */
const FIELDS: Record<string, [string, string]> = {
  full_name: ['ناوی تەواو', 'Full name'], first_name: ['ناوی یەکەم', 'First name'], name: ['ناو', 'Name'],
  name_ku: ['ناو (کوردی)', 'Name (Kurdish)'], name_en: ['ناو (ئینگلیزی)', 'Name (English)'], keu_id: ['ژمارەی KEU', 'KEU no.'],
  phone: ['تەلەفۆن', 'Phone'], email: ['ئیمەیڵ', 'Email'], login: ['ناوی چوونەژوورەوە', 'User name'], address: ['ناونیشان', 'Address'],
  city_id: ['شار', 'City'], branch_id: ['لق', 'Branch'], rank_id: ['پلە', 'Rank'], field_id: ['پسپۆڕی', 'Field'],
  role: ['ڕۆڵ', 'Role'], status: ['دۆخ', 'Status'], status_id: ['دۆخ', 'Status'], type_id: ['جۆر', 'Type'], level: ['پلە', 'Level'],
  permissions: ['دەسەڵاتەکان', 'Permissions'], can_sign_in: ['دەتوانێت بچێتە ژوورەوە', 'Can sign in'], password: ['وشەی نهێنی', 'Password'],
  amount: ['بڕ', 'Amount'], currency: ['دراو', 'Currency'], receipt_no: ['ژمارەی پسوڵە', 'Receipt no.'], payer_id: ['پارەدەر', 'Payer'],
  hold_years: ['ساڵانی هەڵپەساردن', 'Years on hold'], starts_on: ['لە بەرواری', 'From'], ends_on: ['تا بەرواری', 'Until'], last_year: ['دوایین ساڵ کە ئەژمار دەکرێت', 'Last year counted'],
  doc_no: ['ژمارەی نووسراو', 'Document no.'], reason: ['هۆکار', 'Reason'],
  year: ['ساڵ', 'Year'], years: ['ساڵەکان', 'Years'], exempt_years: ['ساڵە لێخۆشبووەکان', 'Exempt years'], old_receipts: ['وەسڵە کۆنەکان', 'Old receipts'], paid_on: ['بەرواری پارەدان', 'Paid on'], paid_by_name: ['ناوی هێنەر', 'Handed in by'], voided_reason: ['هۆی هەڵوەشاندنەوە', 'Void reason'], bureau_id: ['نووسینگە', 'Bureau'], engineer_id: ['ئەندازیار', 'Engineer'],
  is_active: ['چالاک', 'Active'], sort_order: ['ڕیزبەندی', 'Sort order'], job_title: ['ناونیشانی کار', 'Job title'], note: ['تێبینی', 'Note'],
};

/** A logged value as text: null and empty lists as —, objects as JSON. */
function show(v: unknown): string {
  if (v === null || v === undefined || v === '') return '—';
  if (typeof v === 'boolean') return v ? '✓' : '✗';
  if (Array.isArray(v) && v.every((x) => typeof x !== 'object')) return v.length ? v.join(', ') : '—';
  if (typeof v === 'object') return JSON.stringify(v);
  return String(v);
}

/** Who did what, when: every change, sign-in and void, newest first (activity.view). */
export function ActivityView({ nav, focus, onFocus }: { nav: ReactNode; focus: ActivityFocus; onFocus: (f: ActivityFocus) => void }) {
  const { t, number, lang } = useI18n();
  const a = useAdminText();
  const { pageSize: PER_PAGE } = useSettings();
  const menu = useMenu();
  const openEngineer = useEngineerDialog();
  const openBureau = useBureauDialog();
  const openProject = useProjectDialog();
  const [period, setPeriod] = useState<Period>(focus ? 'all' : 'week');
  const [dates, setDates] = useState(range(focus ? 'all' : 'week'));
  const [user, setUser] = useState(focus?.userId ? String(focus.userId) : '');
  const [action, setAction] = useState('');
  const [subject, setSubject] = useState(focus?.subjectType ?? '');
  const [page, setPage] = useState(1);
  const [selected, setSelected] = useState<number | null>(null);
  const [showFilters, setShowFilters] = useState(true);
  const [showPreview, setShowPreview] = useState(true);

  const pick = (p: Period) => { setPeriod(p); setDates(range(p)); };
  useEffect(() => setPage(1), [dates, user, action, subject, focus]);

  const users = useQuery({ queryKey: ['admin-users', 'all'], queryFn: () => api.get<Page<StaffUser>>('/users', { per_page: 200 }).then((r) => r.data), staleTime: 60_000 });
  const query: Query = useMemo(() => ({
    from: dates.from || undefined, to: dates.to || undefined, user_id: user || undefined, action: action || undefined,
    subject_type: subject || undefined, subject_id: focus?.subjectId,
  }), [dates, user, action, subject, focus]);
  const list = useQuery({
    queryKey: ['admin-activity', query, page],
    queryFn: () => api.get<Page<ActivityRow>>('/activity', { ...query, page, per_page: PER_PAGE }),
    placeholderData: keepPreviousData,
  });
  const rows = list.data?.data ?? [];
  const total = list.data?.meta.total ?? 0;
  const chosen = rows.find((r) => r.id === selected) ?? null;
  useEffect(() => {
    if (rows.length > 0 && !rows.some((r) => r.id === selected)) setSelected(rows[0].id);
  }, [rows, selected]);

  const opener = (r: ActivityRow): (() => void) | null => {
    if (!r.subject_id || r.action === 'delete') return null;
    const id = r.subject_id;
    if (r.subject_type === 'engineers') return () => openEngineer(id);
    if (r.subject_type === 'bureaus') return () => openBureau(id);
    if (r.subject_type === 'projects') return () => openProject(id);
    return null;
  };

  const columns: Column<ActivityRow>[] = [
    { key: 'time', label: a('adWhen'), width: '17%', ltr: true, render: (r) => shortTime(r.created_at) },
    { key: 'who', label: a('adWho'), width: '22%', render: (r) => (
      <span className="row" style={{ gap: 8 }}><Avatar name={r.user_name ?? a('adSystem')} size={22} />{r.user_name ?? <span className="muted">{a('adSystem')}</span>}</span>
    ) },
    { key: 'what', label: a('adWhat'), width: '43%', render: (r) => {
      const [icon, tone] = ACTION_ICON[r.action.replace('legacy:', '')] ?? ['doc', 'c-gray'];
      return <span className="row" style={{ gap: 8 }}><Icon name={icon} size={14} className={tone} />{activityText(lang, r.action, r.subject_type ?? '', r.subject_id)}</span>;
    } },
    { key: 'fields', label: a('adChanges'), width: '8%', ltr: true, render: (r) => (r.changes ? number(Object.keys(r.changes).length) : '') },
    { key: 'ip', label: a('adComputer'), width: '10%', ltr: true, render: (r) => <span className="muted">{r.ip_address}</span> },
  ];

  const rowMenu = (r: ActivityRow, x: number, y: number) => {
    const open = opener(r);
    menu.open({
      x, y, head: shortTime(r.created_at),
      items: [
        { label: a('adOpenRecord'), icon: 'edit', disabled: !open, onSelect: () => open?.() },
        { label: a('adOnlyThisRecord'), icon: 'clock', disabled: !r.subject_type || !r.subject_id, onSelect: () => { setSubject(r.subject_type ?? ''); onFocus({ subjectType: r.subject_type ?? undefined, subjectId: r.subject_id ?? undefined }); pick('all'); } },
        { label: a('adOnlyThisUser'), icon: 'user', disabled: !r.user_id, onSelect: () => { setUser(String(r.user_id)); } },
      ],
    });
  };

  useShortcut(keys.plain('F5'), () => void list.refetch());

  const userName = (id: string) => users.data?.find((u) => String(u.id) === id)?.full_name ?? (focus?.userName || `#${id}`);
  const chips = ([
    user && ['user', `${a('adWho')}: ${userName(user)}`],
    action && ['action', `${a('adAction')}: ${activityText(lang, action, '', null)}`],
    subject && ['subject', `${a('adRecordType')}: ${activityText(lang, 'x', subject, null).replace(/^x /, '')}${focus?.subjectId ? ` #${focus.subjectId}` : ''}`],
  ].filter(Boolean)) as [string, string][];
  const clearChip = (k: string) => {
    if (k === 'user') setUser('');
    if (k === 'action') setAction('');
    if (k === 'subject') { setSubject(''); onFocus(null); }
  };

  return (
    <>
      <Ribbon>
        <RibbonGroup label={a('adPeriod')}>
          <RibbonButton icon="calendar" label={a('adToday')} pressed={period === 'today'} onClick={() => pick('today')} />
          <RibbonColumn>
            <RibbonSmall icon="calendar" tone="blue" label={a('adWeek')} pressed={period === 'week'} onClick={() => pick('week')} />
            <RibbonSmall icon="calendar" tone="blue" label={a('adMonth')} pressed={period === 'month'} onClick={() => pick('month')} />
            <RibbonSmall icon="list" tone="blue" label={a('adAllTime')} pressed={period === 'all'} onClick={() => pick('all')} />
          </RibbonColumn>
        </RibbonGroup>
        <RibbonGroup label={a('adRecord')}>
          <RibbonButton icon="edit" label={a('adOpenRecord')} onClick={() => chosen && opener(chosen)?.()} disabled={!chosen || !opener(chosen)} />
        </RibbonGroup>
        <RibbonGroup label={t('data')}>
          <RibbonButton icon="refresh" label={t('rbRefresh')} onClick={() => void list.refetch()} shortcut="F5" />
        </RibbonGroup>
        <RibbonGroup label={t('view')}>
          <RibbonColumn>
            <RibbonSmall icon="filter" tone="blue" label={t('rbFilters')} pressed={showFilters} onClick={() => setShowFilters(!showFilters)} />
            <RibbonSmall icon="eye" tone="blue" label={t('rbPreview')} pressed={showPreview} onClick={() => setShowPreview(!showPreview)} />
          </RibbonColumn>
        </RibbonGroup>
      </Ribbon>
      <StatusText>{number(total)} {a('adEvents')}</StatusText>

      {showFilters && (
        <Pane width={236}>
          {nav}
          <PaneTitle>{a('adPeriod')}</PaneTitle>
          <div className="col" style={{ padding: '0 12px', gap: 10 }}>
            <DateField label={a('adFrom')} value={dates.from} onValue={(v) => { setPeriod('custom'); setDates({ ...dates, from: v }); }} />
            <DateField label={a('adTo')} value={dates.to} onValue={(v) => { setPeriod('custom'); setDates({ ...dates, to: v }); }} />
          </div>
          <PaneTitle action={chips.length > 0 && <button type="button" className="small" style={{ border: 'none', background: 'none', color: 'var(--accent)', cursor: 'pointer' }} onClick={() => { setUser(''); setAction(''); setSubject(''); onFocus(null); }}>{t('clear')}</button>}>
            {t('filters')}
          </PaneTitle>
          <div className="col" style={{ padding: '0 12px 12px', gap: 10 }}>
            <SelectField label={a('adWho')} value={user} onValue={setUser} placeholder={t('all')}
              options={(users.data ?? []).map((u) => ({ value: String(u.id), label: u.full_name }))} />
            <SelectField label={a('adAction')} value={action} onValue={setAction} placeholder={t('all')}
              options={ACTIONS.map((x) => ({ value: x, label: activityText(lang, x, '', null) }))} />
            <SelectField label={a('adRecordType')} value={subject} onValue={(v) => { setSubject(v); if (focus?.subjectId) onFocus(null); }} placeholder={t('all')}
              options={SUBJECTS.map((x) => ({ value: x, label: activityText(lang, 'x', x, null).replace(/^x /, '') }))} />
          </div>
        </Pane>
      )}

      <div className="col grow">
        <Toolbar>
          {chips.length === 0 && <span className="muted small">{a('adActivityHint')}</span>}
          {chips.map(([key, text]) => (
            <button key={key} type="button" className="chip info" onClick={() => clearChip(key)} aria-label={`${t('clear')} ${text}`}>
              {text} <Icon name="x" size={11} />
            </button>
          ))}
          <span className="grow" />
          {list.isFetching && <Spinner size={16} />}
          <span className="muted small">{number(total)} {t('results')}</span>
        </Toolbar>
        <DataTable label={a('adActivity')} columns={columns} rows={rows} rowKey={(r) => r.id} selected={selected}
          onSelect={(r) => setSelected(r.id)} onOpen={(r) => opener(r)?.()} onContextMenu={rowMenu}
          loading={list.isLoading} empty={t('noResults')} />
        <Pager page={page} lastPage={list.data?.meta.last_page ?? 1} perPage={PER_PAGE} total={total} onPage={setPage} />
      </div>

      {showPreview && (
        <Pane width={360} side="end">
          {chosen ? <EventPreview row={chosen} onOpen={opener(chosen)} /> : <div className="empty">{a('adSelectEvent')}</div>}
        </Pane>
      )}
      <Menu state={menu.state} onClose={menu.close} />
    </>
  );
}

function EventPreview({ row, onOpen }: { row: ActivityRow; onOpen: (() => void) | null }) {
  const { lang } = useI18n();
  const a = useAdminText();
  const [icon, tone] = ACTION_ICON[row.action.replace('legacy:', '')] ?? ['doc', 'c-gray'];
  const changes = Object.entries(row.changes ?? {});
  // A bureau's status is logged by its kind (hold, frozen, …): show the name staff know.
  const kinds = useStatusKinds();
  const value = (field: string, v: unknown) => (row.action === 'status' && field === 'status' && KINDS.includes(v as Kind) ? kinds.label(v as Kind) : show(v));
  return (
    <>
      <div className="col" style={{ padding: '18px 18px 12px', gap: 8, borderBottom: '1px solid var(--line-2)' }}>
        <div className="row" style={{ gap: 8 }}>
          <Icon name={icon} size={20} className={tone} />
          <b style={{ fontSize: 14.5 }} className="grow">{activityText(lang, row.action, row.subject_type ?? '', row.subject_id)}</b>
        </div>
        <dl style={{ margin: 0, display: 'grid', gridTemplateColumns: '90px minmax(0, 1fr)', gap: '6px 10px', fontSize: 12.5 }}>
          <dt className="muted">{a('adWho')}</dt><dd style={{ margin: 0 }}>{row.user_name ?? a('adSystem')}</dd>
          <dt className="muted">{a('adWhen')}</dt><dd style={{ margin: 0 }} className="ltr">{shortTime(row.created_at)}</dd>
          <dt className="muted">{a('adComputer')}</dt><dd style={{ margin: 0 }} className="ltr">{row.ip_address ?? '—'}</dd>
        </dl>
        {onOpen && <Button size="sm" icon="edit" onClick={onOpen}>{a('adOpenRecord')}</Button>}
      </div>
      <div style={{ padding: '10px 14px 18px', overflow: 'auto' }}>
        <b className="small">{a('adChanges')}</b>
        {changes.length === 0 ? <p className="muted small">{a('adNoChanges')}</p> : (
          <table className="mini-diff" style={{ width: '100%', marginTop: 6, borderCollapse: 'collapse', fontSize: 12, tableLayout: 'fixed' }}>
            <thead>
              <tr style={{ background: 'var(--surface-2, #f4f6f8)' }}>
                <th style={{ textAlign: 'start', padding: '5px 6px', width: '30%' }}>{a('adField')}</th>
                <th style={{ textAlign: 'start', padding: '5px 6px' }}>{a('adBefore')}</th>
                <th style={{ textAlign: 'start', padding: '5px 6px' }}>{a('adAfter')}</th>
              </tr>
            </thead>
            <tbody>
              {changes.map(([field, v]) => (
                <tr key={field} style={{ borderTop: '1px solid var(--line-2)', verticalAlign: 'top' }}>
                  <td style={{ padding: '5px 6px', overflowWrap: 'anywhere' }} title={field}>{FIELDS[field]?.[lang === 'ku' ? 0 : 1] ?? <span className="ltr" style={{ fontFamily: 'Consolas, monospace' }}>{field}</span>}</td>
                  <td dir="auto" style={{ padding: '5px 6px', color: '#b42318', overflowWrap: 'anywhere', textAlign: 'start' }}><s style={{ textDecorationColor: '#f4a7a1' }}>{value(field, v.old)}</s></td>
                  <td dir="auto" style={{ padding: '5px 6px', color: '#1f7a3a', overflowWrap: 'anywhere', textAlign: 'start' }}>{value(field, v.new)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    </>
  );
}
