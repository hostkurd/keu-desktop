import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { api, ApiError, type Page, type Single } from '../../lib/api';
import { useAuth } from '../../lib/auth';
import { useI18n } from '../../lib/i18n';
import { useLookups } from '../../lib/lookups';
import type { Engineer } from '../../lib/types';
import { useDocument, useDocs, useShortcut, keys } from '../../shell/docs';
import { Ribbon, RibbonButton, RibbonColumn, RibbonGroup, RibbonSmall } from '../../shell/ribbon';
import { StatusText } from '../../shell/StatusText';
import { Button, Chip, SearchBox, SelectField, TextArea } from '../../ui/controls';
import { useGrid, type Column } from '../../ui/DataTable';
import { useGridExport } from '../../ui/gridExport';
import { ExportRibbonGroup, ListFrame } from '../../ui/ListFrame';
import { Highlight } from '../../ui/Highlight';
import { Icon, type IconName } from '../../ui/Icon';
import { NavItem, Pane, PaneTitle } from '../../ui/layout';
import { Dialog, Menu, useMenu, useToast } from '../../ui/popups';
import { useEngineerDialog } from '../engineers/EngineerDialog';
import { useEngineerFees } from '../fees/feesApi';
import { useLetterDialog } from '../letters/LetterDialog';
import { FIELD_KEY, LANG_KEY, LETTER_KEY, usePortalText, type PtKey } from './text';
import { askView, onView, PORTAL_PATHS, takeView } from './nav';

/**
 * Requests engineers send from the portal (portal.keu92.org): changes to
 * their details, and letters. Staff do the work in the usual screens (edit
 * the engineer, write the letter), then mark the request Ready (a letter can
 * be collected), Done, or Rejected with a reason; the engineer sees each step
 * and our note in the portal.
 */

export type ReqStatus = 'pending' | 'ready' | 'done' | 'rejected' | 'cancelled';
/** Who sent it: engineers now; bureaus and project owners join the portal later. */
export type PortalUserKind = 'engineer' | 'bureau' | 'owner';
export const FROM_KEY: Record<PortalUserKind, PtKey> = { engineer: 'pnEngineer', bureau: 'pnBureau', owner: 'pnOwner' };
const FROM_ICON: Record<PortalUserKind, IconName> = { engineer: 'user', bureau: 'building', owner: 'project' };
export function fromChip(k: PortalUserKind, w: ReturnType<typeof usePortalText>) {
  return <span className={`pn-from ${k}`}><Icon name={FROM_ICON[k]} size={13} />{w(FROM_KEY[k])}</span>;
}

export type PortalRequest = {
  from?: PortalUserKind;
  id: number; number: string; type: 'change' | 'letter' | 'message'; status: ReqStatus;
  engineer: { id: number; keu_id: number; full_name: string; branch_id: number | null; phone: string | null };
  details: { subject?: string; message?: string; field?: string; value?: string; note?: string | null; letter_type?: string; addressed_to?: string; purpose?: string | null; language?: string; branch_id?: number };
  staff_note: string | null; handled_by: { id: number; name: string | null } | null; handled_at: string | null; created_at: string;
};
type View = 'open' | ReqStatus | 'all';
type Action = 'ready' | 'done' | 'rejected' | 'reply';

const STATUS_TONE: Record<ReqStatus, 'ok' | 'warn' | 'bad' | 'info' | 'mute'> = { pending: 'warn', ready: 'info', done: 'ok', rejected: 'bad', cancelled: 'mute' };
const STATUS_KEY: Record<ReqStatus, PtKey> = { pending: 'prPending', ready: 'prReady', done: 'prDone', rejected: 'prRejected', cancelled: 'prCancelled' };
const ymdhm = (d: string | null | undefined) => (d ? `${d.slice(0, 10).replace(/-/g, '/')} ${d.slice(11, 16)}` : '');
const plain = (s: string) => s.replace(/[ەه]/g, 'ه').replace(/\s+/g, ' ').trim().toLowerCase();

export function usePortalCounts(enabled = true) {
  return useQuery({
    queryKey: ['portal-requests', 'counts'], enabled, refetchInterval: 120_000,
    queryFn: () => api.get<Single<{ pending: number; ready: number }>>('/portal-requests/counts').then((r) => r.data),
  });
}

export function statusChip(s: ReqStatus, w: ReturnType<typeof usePortalText>, type?: PortalRequest['type']) {
  return <Chip tone={STATUS_TONE[s]}>{w(type === 'message' && s === 'done' ? 'prAnswered' : STATUS_KEY[s])}</Chip>;
}

const TYPE_ICON: Record<PortalRequest['type'], IconName> = { change: 'edit', letter: 'letter', message: 'mail' };
const TYPE_KEY: Record<PortalRequest['type'], PtKey> = { change: 'prChange', letter: 'prLetter', message: 'prMessage' };
function typeChip(x: PortalRequest, w: ReturnType<typeof usePortalText>) {
  return <span className={`pr-type ${x.type}`}><Icon name={TYPE_ICON[x.type]} size={13} />{w(TYPE_KEY[x.type])}</span>;
}

/** One line saying what was asked: "Mobile number: 0750…" or "To whom it may concern → Bank". */
function useSummary() {
  const w = usePortalText();
  return (x: PortalRequest) => (x.type === 'message' ? `${x.details.subject ?? ''}` : x.type === 'change'
    ? `${w(FIELD_KEY[x.details.field ?? 'other'] ?? 'fOther')}: ${x.details.value ?? ''}`
    : `${w(LETTER_KEY[x.details.letter_type ?? 'other'] ?? 'lOther')} · ${x.details.addressed_to ?? ''}`);
}

export function PortalRequestsPage() {
  const w = usePortalText();
  const { t, number, lang } = useI18n();
  const { can } = useAuth();
  const lookups = useLookups();
  const menu = useMenu();
  const docs = useDocs();
  const qc = useQueryClient();
  const openEngineer = useEngineerDialog();
  const openLetter = useLetterDialog();
  const summary = useSummary();
  useDocument(w('prTab'), 'globe');
  const kindOf = (x: PortalRequest): PortalUserKind => x.from ?? 'engineer';

  const [view, setView] = useState<View>('open');
  const [type, setType] = useState('');
  const [from, setFrom] = useState<PortalUserKind | ''>('');
  // Another screen (Engineers ribbon, Accounts) may ask for a view.
  useEffect(() => {
    const v = takeView('requests');
    if (v) setView(v as View);
    return onView('requests', (x) => setView(x as View));
  }, []);
  const [q, setQ] = useState('');
  const [selected, setSelected] = useState<number | null>(null);
  const [acting, setActing] = useState<{ row: PortalRequest; action: Action } | null>(null);
  const mayHandle = can('portal.requests');

  const list = useQuery({
    queryKey: ['portal-requests', 'list'],
    queryFn: () => api.get<Page<PortalRequest>>('/portal-requests', { status: 'all', per_page: 200 }).then((r) => r.data),
  });
  const all = list.data ?? [];
  const inView = (x: PortalRequest, v: View) => (v === 'all' ? true : v === 'open' ? x.status === 'pending' || x.status === 'ready' : x.status === v);
  const rows = useMemo(() => {
    const words = plain(q).split(' ').filter(Boolean);
    return all.filter((x) => inView(x, view) && (!type || x.type === type) && (!from || kindOf(x) === from)
      && words.every((wd) => plain(`${x.engineer.keu_id} ${x.engineer.full_name} ${x.number}`).includes(wd)));
  }, [all, view, type, from, q]); // eslint-disable-line react-hooks/exhaustive-deps
  const chosen = rows.find((x) => x.id === selected) ?? rows[0] ?? null;
  const count = (v: View) => all.filter((x) => inView(x, v) && (!type || x.type === type) && (!from || kindOf(x) === from)).length;
  // Only the kinds of portal user that exist are listed (engineers for now).
  const kinds = (['engineer', 'bureau', 'owner'] as PortalUserKind[]).filter((k) => k === 'engineer' || all.some((x) => kindOf(x) === k));

  const columns: Column<PortalRequest>[] = [
    { key: 'number', label: w('prNumber'), width: '9%', ltr: true, bold: true, text: (x) => x.number, render: (x) => x.number },
    { key: 'date', label: w('prDate'), width: '11%', ltr: true, text: (x) => x.created_at, render: (x) => <span title={ymdhm(x.created_at)}>{x.created_at.slice(0, 10).replace(/-/g, '/')}</span> },
    { key: 'from', label: w('pnFrom'), width: '9%', text: (x) => w(FROM_KEY[kindOf(x)]), render: (x) => fromChip(kindOf(x), w) },
    { key: 'engineer', label: w('prEngineer'), width: '19%', text: (x) => x.engineer.full_name, render: (x) => (
      <span className="row" style={{ gap: 6 }}><span className="muted ltr">{x.engineer.keu_id}</span><Highlight text={x.engineer.full_name} q={q} /></span>) },
    { key: 'type', label: w('prType'), width: '10%', text: (x) => w(TYPE_KEY[x.type]), render: (x) => typeChip(x, w) },
    { key: 'what', label: w('prWhat'), width: '20%', text: summary, render: (x) => <span className="pr-what">{summary(x)}</span> },
    { key: 'branch', label: w('prBranch'), width: '10%', hidden: true, text: (x) => lookups.label('branches', x.engineer.branch_id), render: (x) => lookups.label('branches', x.engineer.branch_id) },
    { key: 'status', label: w('prStatus'), width: '10%', text: (x) => w(STATUS_KEY[x.status]), render: (x) => statusChip(x.status, w, x.type) },
    { key: 'staff', label: w('prHandledBy'), width: '10%', text: (x) => x.handled_by?.name ?? '', render: (x) => x.handled_by?.name ?? <span className="muted">—</span> },
  ];
  const grid = useGrid('portal-requests', columns);
  const exporter = useGridExport<PortalRequest>();
  const viewLabel: Record<View, string> = { open: w('prOpen'), pending: w('prPending'), ready: w('prReady'), done: w('prDone'), rejected: w('prRejected'), cancelled: w('prCancelled'), all: w('prAll') };
  const source = () => ({ title: w('prTab'), fileName: lang === 'en' ? 'portal-requests' : 'داواکارییەکانی-پۆرتاڵ', subtitle: [viewLabel[view], q].filter(Boolean).join(' · '), grid, total: rows.length, rows: async () => rows });

  const can_ = (x: PortalRequest | null, a: Action) => !!x && mayHandle && x.status !== 'cancelled' && x.status !== 'done' && x.status !== 'rejected'
    && (a !== 'ready' || (x.type === 'letter' && x.status === 'pending')) && (a === 'reply' ? x.type === 'message' : x.type !== 'message' || a === 'rejected');
  const work = (x: PortalRequest) => (x.type === 'message' ? setActing({ row: x, action: 'reply' }) : x.type === 'change' ? openEngineer(x.engineer.id) : openLetter({ new: true, engineer: { id: x.engineer.id, keu_id: x.engineer.keu_id, full_name: x.engineer.full_name } }));
  const profile = (x: PortalRequest) => docs.open(`/engineers/${x.engineer.id}`);
  const openAccounts = (v: string) => { askView('accounts', v); docs.open(PORTAL_PATHS.accounts); };

  const rowMenu = (x: PortalRequest, mx: number, my: number) => menu.open({
    x: mx, y: my, head: <span><span className="ltr">{x.number}</span> · {x.engineer.full_name}</span>,
    items: [
      { label: w(x.type === 'message' ? 'prReply' : x.type === 'change' ? 'prEditEngineer' : 'prWriteLetter'), icon: TYPE_ICON[x.type], shortcut: 'Enter', onSelect: () => work(x) },
      { label: w('prOpenProfile'), icon: 'user', onSelect: () => profile(x) },
      { separator: true },
      { label: w('prMarkReady'), icon: 'clock', disabled: !can_(x, 'ready'), onSelect: () => setActing({ row: x, action: 'ready' }) },
      { label: w('prMarkDone'), icon: 'check', disabled: !can_(x, 'done'), onSelect: () => setActing({ row: x, action: 'done' }) },
      { separator: true },
      { label: w('prReject'), icon: 'void', danger: true, disabled: !can_(x, 'rejected'), onSelect: () => setActing({ row: x, action: 'rejected' }) },
    ],
  });

  useShortcut(keys.plain('F5'), () => void list.refetch());
  useShortcut(keys.plain('Enter'), () => chosen && work(chosen), !!chosen && !acting);

  const views: [View, IconName][] = [['open', 'list'], ['pending', 'clock'], ['ready', 'bell'], ['done', 'check'], ['rejected', 'void'], ['cancelled', 'x'], ['all', 'list']];

  return (
    <>
      <Ribbon>
        <RibbonGroup label={w('pnRequestsGroup')} icon="list">
          <RibbonButton icon="list" tone="blue" label={w('prOpen')} pressed={view === 'open'} badge={count('pending') || undefined} onClick={() => setView('open')} />
          <RibbonButton icon="clock" tone="amber" label={w('prPending')} pressed={view === 'pending'} onClick={() => setView('pending')} />
          <RibbonButton icon="bell" tone="violet" label={w('prReady')} pressed={view === 'ready'} onClick={() => setView('ready')} />
          <RibbonButton icon="grid" tone="gray" label={w('prAll')} pressed={view === 'all'} onClick={() => setView('all')} />
        </RibbonGroup>
        <RibbonGroup label={w('prRequest')}>
          <RibbonButton icon={TYPE_ICON[chosen?.type ?? 'change']} tone="blue" label={w(chosen?.type === 'message' ? 'prReply' : chosen?.type === 'letter' ? 'prWriteLetter' : 'prEditEngineer')} onClick={() => chosen && work(chosen)} disabled={!chosen} shortcut="Enter" />
          <RibbonButton changes icon="clock" tone="blue" label={w('prMarkReady')} onClick={() => chosen && setActing({ row: chosen, action: 'ready' })} disabled={!can_(chosen, 'ready')} />
          <RibbonButton changes icon="check" tone="green" label={w('prMarkDone')} onClick={() => chosen && setActing({ row: chosen, action: 'done' })} disabled={!can_(chosen, 'done')} />
          <RibbonButton changes icon="void" tone="red" label={w('prRejectYes')} onClick={() => chosen && setActing({ row: chosen, action: 'rejected' })} disabled={!can_(chosen, 'rejected')} />
          <RibbonColumn>
            <RibbonSmall icon="user" label={w('prOpenProfile')} onClick={() => chosen && profile(chosen)} disabled={!chosen} />
          </RibbonColumn>
        </RibbonGroup>
        <RibbonGroup label={w('paAccounts')} icon="key">
          <RibbonButton icon="key" tone="amber" label={w('paAccounts')} onClick={() => openAccounts('all')} disabled={!can('portal.accounts')} />
          <RibbonColumn>
            <RibbonSmall icon="clock" label={w('paWaiting')} onClick={() => openAccounts('waiting')} disabled={!can('portal.accounts')} />
            <RibbonSmall icon="pause" label={w('paOff')} onClick={() => openAccounts('off')} disabled={!can('portal.accounts')} />
          </RibbonColumn>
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
      <StatusText>{number(rows.length)} {w('prWords')}{chosen ? ` · ${t('selected')}: ${chosen.number}` : ''}</StatusText>

      <Pane width={236}>
        <PaneTitle>{w('prViews')}</PaneTitle>
        <div style={{ padding: '0 6px' }} className="col">
          {views.map(([v, icon]) => <NavItem key={v} icon={icon} label={viewLabel[v]} count={number(count(v))} active={view === v} onClick={() => setView(v)} />)}
        </div>
        <PaneTitle>{w('pnFrom')}</PaneTitle>
        <div style={{ padding: '0 6px' }} className="col">
          <NavItem icon="users" label={t('all')} count={number(all.filter((x) => inView(x, view)).length)} active={!from} onClick={() => setFrom('')} />
          {kinds.map((k) => <NavItem key={k} icon={FROM_ICON[k]} label={w(FROM_KEY[k])} count={number(all.filter((x) => inView(x, view) && kindOf(x) === k).length)} active={from === k} onClick={() => setFrom(k)} />)}
        </div>
        <PaneTitle>{t('filters')}</PaneTitle>
        <div className="col" style={{ padding: '0 12px 12px', gap: 10 }}>
          <SelectField label={w('prType')} value={type} onValue={setType} placeholder={t('all')} options={[{ value: 'change', label: w('prChange') }, { value: 'letter', label: w('prLetter') }, { value: 'message', label: w('prMessage') }]} />
        </div>
      </Pane>

      <ListFrame
        search={<SearchBox value={q} onValue={setQ} placeholder={`${w('prSearch')}  (Ctrl+F)`} width={340} />}
        fetching={list.isFetching}
        total={rows.length}
        exporter={exporter}
        source={source}
        grid={grid}
        pager={{ page: 1, lastPage: 1, perPage: Math.max(rows.length, 1), onPage: () => {} }}
        table={{
          label: w('prTab'), rows, rowKey: (x) => x.id, selected: chosen?.id ?? null, onSelect: (x) => setSelected(x.id),
          onOpen: work, onContextMenu: rowMenu, loading: list.isLoading, empty: t('noResults'),
        }}
      />

      <Pane width={340} side="end">
        {chosen ? <Preview row={chosen} onWork={() => work(chosen)} onAct={(a) => setActing({ row: chosen, action: a })} may={(a) => can_(chosen, a)} onProfile={() => profile(chosen)} /> : <div className="empty">{w('prSelectRow')}</div>}
      </Pane>

      <Menu state={menu.state} onClose={menu.close} />
      {acting && <ActDialog row={acting.row} action={acting.action} onClose={() => setActing(null)} onSaved={() => void qc.invalidateQueries({ queryKey: ['portal-requests'] })} />}
    </>
  );
}

function Preview({ row, onWork, onAct, may, onProfile }: { row: PortalRequest; onWork: () => void; onAct: (a: Action) => void; may: (a: Action) => boolean; onProfile: () => void }) {
  const w = usePortalText();
  const lookups = useLookups();
  const d = row.details;
  const eng = useQuery({ queryKey: ['engineer', row.engineer.id], enabled: row.type === 'change',
    queryFn: () => api.get<Single<Engineer>>(`/engineers/${row.engineer.id}`).then((r) => r.data) }).data;
  const fees = useEngineerFees(row.type === 'letter' ? row.engineer.id : null).data;
  const now = eng ? ({ phone: eng.phone, email: eng.email, address: eng.address, name: eng.full_name } as Record<string, string | null>)[d.field ?? ''] ?? null : null;

  return (
    <div className="col" style={{ minHeight: 0, flex: 1 }}>
      <div className="pr-head">
        <div className="row" style={{ gap: 8 }}>
          <b className="ltr" style={{ fontSize: 15 }}>{row.number}</b>
          {typeChip(row, w)}
          <span className="grow" />
          {statusChip(row.status, w, row.type)}
        </div>
        <button type="button" className="pr-who" onClick={onProfile}>
          <Icon name="user" size={15} /><span className="muted ltr">{row.engineer.keu_id}</span><b>{row.engineer.full_name}</b>
        </button>
        <span className="muted small">{w('prSent', { date: ymdhm(row.created_at) })}</span>
      </div>

      {row.type === 'message' ? (
        <div className="pr-body">
          <div className="pr-label">{d.subject}</div>
          <div className="pm-body">{d.message}</div>
        </div>
      ) : row.type === 'change' ? (
        <div className="pr-body">
          <div className="pr-label">{w(FIELD_KEY[d.field ?? 'other'] ?? 'fOther')}</div>
          <div className="pr-diff">
            <div className="pr-old"><span>{w('prCurrent')}</span><b>{now || '—'}</b></div>
            <Icon name="chevd" size={16} />
            <div className="pr-new"><span>{w('prAsked')}</span><b>{d.value}</b></div>
          </div>
          {d.note && <div className="pr-note"><span>{w('prNote')}</span>{d.note}</div>}
        </div>
      ) : (
        <div className="pr-body">
          <dl className="pr-facts">
            <dt>{w('prLetterType')}</dt><dd>{w(LETTER_KEY[d.letter_type ?? 'other'] ?? 'lOther')}</dd>
            <dt>{w('prAddressed')}</dt><dd><b>{d.addressed_to}</b></dd>
            <dt>{w('prPurpose')}</dt><dd>{d.purpose || <span className="muted">—</span>}</dd>
            <dt>{w('prLanguage')}</dt><dd>{w(LANG_KEY[d.language ?? 'ku'] ?? 'langKu')}</dd>
            <dt>{w('prCollectAt')}</dt><dd>{lookups.label('branches', d.branch_id ?? null)}</dd>
          </dl>
          {fees && (fees.unpaid_years.length === 0
            ? <div className="pr-fees ok"><Icon name="check" size={15} />{w('prFeesOk')}</div>
            : <div className="pr-fees bad"><Icon name="alert" size={15} />{w('prFeesOwe', { years: fees.unpaid_years.join('، ') })}</div>)}
        </div>
      )}

      {row.staff_note && <div className={'pr-answer' + (row.type === 'message' ? ' reply' : '')}><span>{w(row.type === 'message' ? 'prReplyTitle' : 'prStaffNote')}{row.handled_by?.name ? ` · ${row.handled_by.name}` : ''}</span>{row.staff_note}</div>}
      {row.status === 'cancelled' && <div className="pr-answer mute">{w('prCancelledByEng')}</div>}

      {row.type === 'message' && row.status === 'pending' && (
        <>
          <div className="pr-hint"><Icon name="info" size={14} /><span>{w('prReplyHint')}</span></div>
          <div className="pr-actions">
            <Button variant="primary" icon="send" onClick={onWork} disabled={!may('reply')} style={{ gridColumn: 'span 2' }}>{w('prReply')}</Button>
          </div>
        </>
      )}
      {row.type !== 'message' && (row.status === 'pending' || row.status === 'ready') && (
        <>
          <div className="pr-hint"><Icon name="info" size={14} /><span>{w(row.type === 'change' ? 'prChangeHint' : 'prLetterHint')}</span></div>
          <div className="pr-actions">
            <Button variant="primary" icon={row.type === 'letter' ? 'letter' : 'edit'} onClick={onWork} style={{ gridColumn: 'span 2' }}>{w(row.type === 'letter' ? 'prWriteLetter' : 'prEditEngineer')}</Button>
            {row.type === 'letter' && row.status === 'pending'
              ? <Button icon="clock" onClick={() => onAct('ready')} disabled={!may('ready')}>{w('prMarkReady')}</Button>
              : <Button icon="check" onClick={() => onAct('done')} disabled={!may('done')}>{w('prMarkDone')}</Button>}
            <Button icon="void" onClick={() => onAct('rejected')} disabled={!may('rejected')}>{w('prReject')}</Button>
            {row.type === 'letter' && row.status === 'pending' && <Button icon="check" onClick={() => onAct('done')} disabled={!may('done')} style={{ gridColumn: 'span 2' }}>{w('prMarkDone')}</Button>}
          </div>
        </>
      )}
    </div>
  );
}

/** Ready / Done / Reject, with a note the engineer sees (required to reject). */
function ActDialog({ row, action, onClose, onSaved }: { row: PortalRequest; action: Action; onClose: () => void; onSaved: () => void }) {
  const w = usePortalText();
  const { t } = useI18n();
  const toast = useToast();
  const summary = useSummary();
  const [note, setNote] = useState(row.staff_note ?? '');
  const [busy, setBusy] = useState(false);
  const reject = action === 'rejected';
  const reply = action === 'reply';
  const save = async () => {
    setBusy(true);
    try {
      await api.put(`/portal-requests/${row.id}`, { status: reply ? 'done' : action, staff_note: note.trim() || null });
      onSaved(); onClose();
    } catch (e) { toast(e instanceof ApiError ? e.message : t('error'), 'bad'); } finally { setBusy(false); }
  };
  const title: Record<Action, string> = { ready: w('prMarkReady'), done: w('prMarkDone'), rejected: w('prRejectTitle'), reply: w('prReplyTitle') };
  const body: ReactNode = (
    <div className="col" style={{ gap: 12 }}>
      <div className="pr-act-who"><span className="ltr muted">{row.number}</span><b>{row.engineer.full_name}</b><span className="muted">{summary(row)}</span></div>
      {reply && <div className="pr-note"><span>{row.details.subject}</span>{row.details.message}</div>}
      <TextArea label={reply ? w('prReplyText') : reject ? w('prRejectWhy') : w('prDoneNote')} required={reject || reply} value={note} onValue={setNote} rows={reply ? 5 : 3} maxLength={500} autoFocus />
      {reply && <span className="muted small"><Icon name="info" size={13} /> {w('prReplyHint')}</span>}
    </div>
  );
  return (
    <Dialog icon={reply ? 'mail' : reject ? 'void' : action === 'ready' ? 'clock' : 'check'} iconTone={reject ? 'red' : reply ? 'blue' : 'green'} title={title[action]} width={reply ? 560 : 500} closeOnOverlay={false} onClose={onClose}
      footer={<><span className="grow" /><Button onClick={onClose}>{t('cancel')}</Button>
        <Button variant="primary" icon={reply ? 'send' : reject ? 'void' : 'check'} busy={busy} disabled={(reject || reply) && !note.trim()} onClick={() => void save()}>{reply ? w('prReply') : title[action]}</Button></>}>
      {body}
    </Dialog>
  );
}
