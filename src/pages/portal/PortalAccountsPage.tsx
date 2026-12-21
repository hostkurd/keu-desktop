import { useEffect, useMemo, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { api, ApiError, type Page, type Single } from '../../lib/api';
import { useAuth } from '../../lib/auth';
import { useI18n } from '../../lib/i18n';
import { useLookups } from '../../lib/lookups';
import type { Engineer } from '../../lib/types';
import { useDocument, useDocs, useShortcut, keys } from '../../shell/docs';
import { Ribbon, RibbonButton, RibbonColumn, RibbonGroup, RibbonSmall } from '../../shell/ribbon';
import { StatusText } from '../../shell/StatusText';
import { Chip, SearchBox, SelectField } from '../../ui/controls';
import { useGrid, type Column } from '../../ui/DataTable';
import { useGridExport } from '../../ui/gridExport';
import { ExportRibbonGroup, ListFrame } from '../../ui/ListFrame';
import { Highlight } from '../../ui/Highlight';
import { Icon, type IconName } from '../../ui/Icon';
import { NavItem, Pane, PaneTitle } from '../../ui/layout';
import { Menu, MessageBox, useMenu, useToast } from '../../ui/popups';
import { PortalDialog, type PortalAccount } from './PortalAccount';
import { SendDialog } from './PortalMessagesPage';
import { fromChip, usePortalCounts, type PortalUserKind } from './PortalRequestsPage';
import { askView, onView, PORTAL_PATHS, takeView } from './nav';
import { usePortalText, type PtKey } from './text';

/**
 * Everyone who has a portal account or was given an activation code, in one
 * list: who is active, whose code is still unused or has run out, and who is
 * switched off. Engineers now; bureaus and project owners later (From).
 * Opening a row shows the same portal window as the engineer's profile.
 */

type AccState = 'active' | 'waiting' | 'expired' | 'off';
export type PortalAccountRow = {
  id: number; from: PortalUserKind; state: AccState;
  engineer: { id: number; keu_id: number; full_name: string; branch_id: number | null; phone: string | null };
  activated_at: string | null; last_seen_at: string | null; devices: number;
  code_made_at: string | null; code_valid_until: string | null; code_made_by: string | null;
  requests: number;
};
type View = 'all' | AccState | 'never';

const STATE_TONE: Record<AccState, 'ok' | 'warn' | 'bad' | 'mute'> = { active: 'ok', waiting: 'warn', expired: 'mute', off: 'bad' };
const STATE_KEY: Record<AccState, PtKey> = { active: 'paActive', waiting: 'paWaiting', expired: 'paExpired', off: 'paOff' };
const STATE_ICON: Record<AccState, IconName> = { active: 'check', waiting: 'clock', expired: 'x', off: 'pause' };
const ymd = (d: string | null | undefined) => (d ? d.slice(0, 10).replace(/-/g, '/') : '');
const ymdhm = (d: string | null | undefined) => (d ? `${ymd(d)} ${d.slice(11, 16)}` : '');
const plain = (s: string) => s.replace(/[ەه]/g, 'ه').replace(/\s+/g, ' ').trim().toLowerCase();

export function PortalAccountsPage() {
  const w = usePortalText();
  const { t, number, lang } = useI18n();
  const { can } = useAuth();
  const lookups = useLookups();
  const menu = useMenu();
  const docs = useDocs();
  const qc = useQueryClient();
  const toast = useToast();
  useDocument(w('paTab'), 'key');

  const [view, setView] = useState<View>(() => (takeView('accounts') as View | undefined) ?? 'all');
  useEffect(() => onView('accounts', (v) => setView(v as View)), []);
  const [branch, setBranch] = useState('');
  const [q, setQ] = useState('');
  const [messageTo, setMessageTo] = useState<PortalAccountRow | null>(null);
  const [selected, setSelected] = useState<number | null>(null);
  const [windowFor, setWindowFor] = useState<PortalAccountRow | null>(null);
  const [asking, setAsking] = useState<PortalAccountRow | null>(null);
  const [busy, setBusy] = useState(false);
  const mayManage = can('portal.accounts');
  const waiting = usePortalCounts(can('portal.requests')).data?.pending ?? 0;

  const list = useQuery({
    queryKey: ['portal-accounts', 'list'],
    queryFn: () => api.get<Page<PortalAccountRow>>('/portal-accounts', { per_page: 500 }).then((r) => r.data),
  });
  const all = list.data ?? [];
  const inView = (x: PortalAccountRow, v: View) => (v === 'all' ? true : v === 'never' ? x.state === 'active' && !x.last_seen_at : x.state === v);
  const rows = useMemo(() => {
    const words = plain(q).split(' ').filter(Boolean);
    return all.filter((x) => inView(x, view) && (!branch || String(x.engineer.branch_id) === branch)
      && words.every((wd) => plain(`${x.engineer.keu_id} ${x.engineer.full_name}`).includes(wd)));
  }, [all, view, branch, q]); // eslint-disable-line react-hooks/exhaustive-deps
  const chosen = rows.find((x) => x.id === selected) ?? rows[0] ?? null;
  const count = (v: View) => all.filter((x) => inView(x, v) && (!branch || String(x.engineer.branch_id) === branch)).length;

  const stateChip = (x: PortalAccountRow) => <Chip tone={STATE_TONE[x.state]}>{w(STATE_KEY[x.state])}</Chip>;
  const columns: Column<PortalAccountRow>[] = [
    { key: 'keu', label: w('paKeu'), width: '7%', ltr: true, bold: true, text: (x) => x.engineer.keu_id, render: (x) => x.engineer.keu_id },
    { key: 'name', label: w('prEngineer'), width: '16%', text: (x) => x.engineer.full_name, render: (x) => <Highlight text={x.engineer.full_name} q={q} /> },
    { key: 'from', label: w('pnFrom'), width: '11%', text: (x) => w(x.from === 'engineer' ? 'pnEngineer' : x.from === 'bureau' ? 'pnBureau' : 'pnOwner'), render: (x) => fromChip(x.from, w) },
    { key: 'branch', label: w('prBranch'), width: '9%', text: (x) => lookups.label('branches', x.engineer.branch_id), render: (x) => lookups.label('branches', x.engineer.branch_id) },
    { key: 'state', label: w('paState'), width: '11%', text: (x) => w(STATE_KEY[x.state]), render: stateChip },
    { key: 'activated', label: w('paActivated'), width: '9%', ltr: true, text: (x) => ymd(x.activated_at), render: (x) => ymd(x.activated_at) || <span className="muted">—</span> },
    { key: 'seen', label: w('paLastSeen'), width: '14%', ltr: true, text: (x) => ymdhm(x.last_seen_at), render: (x) => (x.last_seen_at ? ymdhm(x.last_seen_at) : x.state === 'active' ? <span className="muted">{w('paNever')}</span> : <span className="muted">—</span>) },
    { key: 'code', label: w('paCodeUntil'), width: '12%', ltr: true, text: (x) => ymd(x.code_valid_until), render: (x) => (x.code_valid_until && (x.state === 'waiting' || x.state === 'expired') ? <span className={x.state === 'expired' ? 'pa-old' : ''}>{ymd(x.code_valid_until)}</span> : <span className="muted">—</span>) },
    { key: 'by', label: w('paCodeBy'), width: '10%', hidden: true, text: (x) => x.code_made_by ?? '', render: (x) => x.code_made_by ?? <span className="muted">—</span> },
    { key: 'requests', label: w('paRequests'), width: '7%', ltr: true, text: (x) => x.requests, render: (x) => (x.requests ? number(x.requests) : <span className="muted">0</span>) },
  ];
  const grid = useGrid('portal-accounts', columns);
  const exporter = useGridExport<PortalAccountRow>();
  const viewLabel: Record<View, string> = { all: w('paAll'), active: w('paActive'), never: w('paNever'), waiting: w('paWaiting'), expired: w('paExpired'), off: w('paOff') };
  const source = () => ({ title: w('paTab'), fileName: lang === 'en' ? 'portal-accounts' : 'هەژمارەکانی-پۆرتاڵ', subtitle: [viewLabel[view], q].filter(Boolean).join(' · '), grid, total: rows.length, rows: async () => rows });

  const asEngineer = (x: PortalAccountRow) => ({ id: x.engineer.id, keu_id: x.engineer.keu_id, full_name: x.engineer.full_name, deceased: 0 } as unknown as Engineer);
  const profile = (x: PortalAccountRow) => docs.open(`/engineers/${x.engineer.id}`);
  const requests = () => { askView('requests', 'open'); docs.open(PORTAL_PATHS.requests); };
  const setActive = async (x: PortalAccountRow, on: boolean) => {
    setBusy(true);
    try {
      await api.put<Single<PortalAccount>>(`/engineers/${x.engineer.id}/portal/active`, { active: on });
      toast(w(on ? 'ptOnDone' : 'ptOffDone')); setAsking(null);
      void qc.invalidateQueries({ queryKey: ['portal-accounts'] });
    } catch (e) { toast(e instanceof ApiError ? e.message : t('error'), 'bad'); } finally { setBusy(false); }
  };

  const rowMenu = (x: PortalAccountRow, mx: number, my: number) => menu.open({
    x: mx, y: my, head: <span><span className="ltr">{x.engineer.keu_id}</span> · {x.engineer.full_name}</span>,
    items: [
      { label: w('paAccount'), icon: 'globe', shortcut: 'Enter', onSelect: () => setWindowFor(x) },
      { label: w('ptNewCode'), icon: 'key', disabled: !mayManage || x.state === 'off', onSelect: () => setWindowFor(x) },
      { label: w('prOpenProfile'), icon: 'user', onSelect: () => profile(x) },
      { separator: true },
      x.state === 'off'
        ? { label: w('ptTurnOn'), icon: 'check', disabled: !mayManage, onSelect: () => void setActive(x, true) }
        : { label: w('ptTurnOff'), icon: 'pause', danger: true, disabled: !mayManage || x.state !== 'active', onSelect: () => setAsking(x) },
    ],
  });

  useShortcut(keys.plain('F5'), () => void list.refetch());
  useShortcut(keys.plain('Enter'), () => chosen && setWindowFor(chosen), !!chosen && !windowFor);

  const views: [View, IconName][] = [['all', 'list'], ['active', 'check'], ['never', 'eye'], ['waiting', 'clock'], ['expired', 'x'], ['off', 'pause']];

  return (
    <>
      <Ribbon>
        <RibbonGroup label={w('pnRequestsGroup')} icon="list">
          <RibbonButton icon="list" tone="blue" label={w('pnInbox')} badge={waiting || undefined} onClick={requests} disabled={!can('portal.requests')} />
        </RibbonGroup>
        <RibbonGroup label={w('paAccount')}>
          <RibbonButton icon="globe" tone="amber" label={w('paAccount')} onClick={() => chosen && setWindowFor(chosen)} disabled={!chosen} shortcut="Enter" />
          <RibbonButton changes icon="key" tone="blue" label={w('ptNewCode')} onClick={() => chosen && setWindowFor(chosen)} disabled={!chosen || !mayManage || chosen.state === 'off'} />
          {chosen?.state === 'off'
            ? <RibbonButton changes icon="check" tone="green" label={w('ptTurnOn')} onClick={() => chosen && void setActive(chosen, true)} disabled={!mayManage} />
            : <RibbonButton changes icon="pause" tone="red" label={w('ptOffYes')} onClick={() => chosen && setAsking(chosen)} disabled={!chosen || !mayManage || chosen.state !== 'active'} />}
          <RibbonButton changes icon="mail" tone="blue" label={w('pmNewMsg')} onClick={() => chosen && setMessageTo(chosen)} disabled={!chosen || chosen.state !== 'active' || !can('portal.messages')} />
          <RibbonColumn>
            <RibbonSmall icon="user" label={w('prOpenProfile')} onClick={() => chosen && profile(chosen)} disabled={!chosen} />
          </RibbonColumn>
        </RibbonGroup>
        <RibbonGroup label={w('prViews')} icon="filter">
          <RibbonButton icon="list" tone="gray" label={w('paAll')} pressed={view === 'all'} onClick={() => setView('all')} />
          <RibbonButton icon="check" tone="green" label={w('paActive')} pressed={view === 'active'} onClick={() => setView('active')} />
          <RibbonButton icon="clock" tone="amber" label={w('paWaiting')} pressed={view === 'waiting'} onClick={() => setView('waiting')} />
          <RibbonButton icon="pause" tone="red" label={w('paOff')} pressed={view === 'off'} onClick={() => setView('off')} />
        </RibbonGroup>
        <RibbonGroup label={t('reports')} icon="chart">
          <RibbonButton icon="mail" tone="violet" label={w('pmMessages')} onClick={() => docs.open(PORTAL_PATHS.messages)} disabled={!can('portal.messages')} />
          <RibbonButton icon="chart" tone="violet" label={w('psSummary')} onClick={() => docs.open(PORTAL_PATHS.summary)} />
        </RibbonGroup>
        <ExportRibbonGroup exporter={exporter} source={source} total={rows.length} />
        <RibbonGroup label={t('data')}>
          <RibbonButton icon="refresh" label={t('rbRefresh')} onClick={() => void list.refetch()} shortcut="F5" />
        </RibbonGroup>
      </Ribbon>
      <StatusText>{number(rows.length)} {w('paWords')}{chosen ? ` · ${t('selected')}: ${chosen.engineer.keu_id}` : ''}</StatusText>

      <Pane width={236}>
        <PaneTitle>{w('prViews')}</PaneTitle>
        <div style={{ padding: '0 6px' }} className="col">
          {views.map(([v, icon]) => <NavItem key={v} icon={icon} label={viewLabel[v]} count={number(count(v))} active={view === v} onClick={() => setView(v)} />)}
        </div>
        <PaneTitle>{t('filters')}</PaneTitle>
        <div className="col" style={{ padding: '0 12px 12px', gap: 10 }}>
          <SelectField label={w('prBranch')} value={branch} onValue={setBranch} placeholder={t('all')} options={lookups.options('branches')} />
        </div>
      </Pane>

      <ListFrame
        search={<SearchBox value={q} onValue={setQ} placeholder={`${w('paSearch')}  (Ctrl+F)`} width={340} />}
        fetching={list.isFetching}
        total={rows.length}
        exporter={exporter}
        source={source}
        grid={grid}
        pager={{ page: 1, lastPage: 1, perPage: Math.max(rows.length, 1), onPage: () => {} }}
        table={{
          label: w('paTab'), rows, rowKey: (x) => x.id, selected: chosen?.id ?? null, onSelect: (x) => setSelected(x.id),
          onOpen: (x) => setWindowFor(x), onContextMenu: rowMenu, loading: list.isLoading, empty: t('noResults'),
        }}
      />

      <Pane width={300} side="end">
        {chosen ? (
          <div className="col" style={{ minHeight: 0, flex: 1 }}>
            <div className="pr-head">
              <button type="button" className="pr-who" onClick={() => profile(chosen)}>
                <Icon name="user" size={15} /><span className="muted ltr">{chosen.engineer.keu_id}</span><b>{chosen.engineer.full_name}</b>
              </button>
              <div className="row" style={{ gap: 6 }}>{fromChip(chosen.from, w)}<span className="muted small">{lookups.label('branches', chosen.engineer.branch_id)}</span></div>
            </div>
            <div className="pr-body">
              <div className={`pt-state ${STATE_TONE[chosen.state]}`}>
                <span className="pt-state-icon"><Icon name={STATE_ICON[chosen.state]} size={20} /></span>
                <div className="col" style={{ gap: 2, minWidth: 0 }}>
                  <b>{w(STATE_KEY[chosen.state])}</b>
                  <span>{chosen.state === 'active' ? (chosen.last_seen_at ? w('ptActiveSub', { date: ymdhm(chosen.last_seen_at) }) : w('ptNeverSeen'))
                    : chosen.state === 'waiting' ? w('ptValidUntil', { date: ymd(chosen.code_valid_until) })
                      : chosen.state === 'expired' ? `${w('paCodeUntil')} ${ymd(chosen.code_valid_until)}` : w('ptOffSub')}</span>
                </div>
              </div>
              <dl className="pr-facts">
                <dt>{w('paActivated')}</dt><dd>{ymd(chosen.activated_at) || <span className="muted">—</span>}</dd>
                <dt>{w('paLastSeen')}</dt><dd>{ymdhm(chosen.last_seen_at) || <span className="muted">—</span>}</dd>
                <dt>{w('paDevices')}</dt><dd>{number(chosen.devices)}</dd>
                <dt>{w('paCodeBy')}</dt><dd>{chosen.code_made_by ? <>{chosen.code_made_by} · <span className="ltr">{ymd(chosen.code_made_at)}</span></> : <span className="muted">—</span>}</dd>
                <dt>{w('paRequests')}</dt><dd>{number(chosen.requests)}</dd>
              </dl>
            </div>
            {chosen.state === 'expired' && <div className="pr-hint"><Icon name="info" size={14} /><span>{w('ptCodeHidden')}</span></div>}
          </div>
        ) : <div className="empty">{w('paSelect')}</div>}
      </Pane>

      <Menu state={menu.state} onClose={menu.close} />
      {messageTo && <SendDialog kind="message" engineer={messageTo.engineer} onClose={() => setMessageTo(null)} />}
      {windowFor && <PortalDialog e={asEngineer(windowFor)} onClose={() => { setWindowFor(null); void qc.invalidateQueries({ queryKey: ['portal-accounts'] }); }} />}
      {asking && (
        <MessageBox kind="warning" title={w('ptOffTitle')} heading={w('ptOffHead')} width={480} onClose={() => setAsking(null)}
          buttons={[{ label: w('ptOffYes'), primary: true, busy, onClick: () => void setActive(asking, false) }, { label: w('ptCancel'), focus: true, onClick: () => setAsking(null) }]}>
          {w('ptOffBody')}
        </MessageBox>
      )}
    </>
  );
}
