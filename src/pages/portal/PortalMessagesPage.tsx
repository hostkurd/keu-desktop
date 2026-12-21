import { useMemo, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { api, ApiError, type Page, type Single } from '../../lib/api';
import { useAuth } from '../../lib/auth';
import { useI18n } from '../../lib/i18n';
import { useLookups } from '../../lib/lookups';
import type { EngineerRef } from '../../lib/types';
import { useDocument, useDocs, useShortcut, keys } from '../../shell/docs';
import { Ribbon, RibbonButton, RibbonGroup } from '../../shell/ribbon';
import { StatusText } from '../../shell/StatusText';
import { Button, SearchBox, Segmented, SelectField, TextArea, TextField } from '../../ui/controls';
import { useGrid, type Column } from '../../ui/DataTable';
import { useGridExport } from '../../ui/gridExport';
import { ExportRibbonGroup, ListFrame } from '../../ui/ListFrame';
import { Highlight } from '../../ui/Highlight';
import { Icon, type IconName } from '../../ui/Icon';
import { NavItem, Pane, PaneTitle } from '../../ui/layout';
import { Dialog, MessageBox, useToast } from '../../ui/popups';
import { EngineerSearch } from '../../ui/SearchBoxes';
import { PORTAL_PATHS } from './nav';
import { usePortalCounts } from './PortalRequestsPage';
import { usePortalText } from './text';

/**
 * Messages staff send to portal users: an announcement to everyone (or one
 * branch or rank), or a personal message to one engineer. Each one lands in
 * the engineer's notification bell in the portal; the list shows how many
 * have read it.
 */

type Audience = { to: 'all' | 'branch' | 'rank' | 'engineer'; branch_id?: number | null; rank_id?: number | null; engineer?: { id: number; keu_id: number; full_name: string } | null };
export type PortalMessage = {
  id: number; kind: 'announcement' | 'message'; title: string; body: string; audience: Audience;
  recipients: number; read: number; sent_by: { id: number; name: string | null } | null; created_at: string;
};
type View = 'all' | 'announcement' | 'message';

const ymdhm = (d: string | null | undefined) => (d ? `${d.slice(0, 10).replace(/-/g, '/')} ${d.slice(11, 16)}` : '');
const plain = (s: string) => s.replace(/[ەه]/g, 'ه').replace(/\s+/g, ' ').trim().toLowerCase();
const KIND_ICON: Record<PortalMessage['kind'], IconName> = { announcement: 'bell', message: 'mail' };

/** "All engineers", "Engineers of Erbil", "Rank: Consultant" or the engineer's name. */
function useAudienceText() {
  const w = usePortalText();
  const lookups = useLookups();
  return (a: Audience) => (a.to === 'all' ? w('pmToAll')
    : a.to === 'branch' ? w('pmBranchOf', { x: lookups.label('branches', a.branch_id) })
    : a.to === 'rank' ? w('pmRankOf', { x: lookups.label('engineer-ranks', a.rank_id) })
    : `${a.engineer?.keu_id ?? ''} · ${a.engineer?.full_name ?? ''}`);
}

function kindChip(k: PortalMessage['kind'], w: ReturnType<typeof usePortalText>) {
  return <span className={`pm-kind ${k}`}><Icon name={KIND_ICON[k]} size={13} />{w(k === 'announcement' ? 'pmKindAnn' : 'pmKindMsg')}</span>;
}

function ReadBar({ m }: { m: PortalMessage }) {
  const w = usePortalText();
  const { number } = useI18n();
  const pct = m.recipients ? Math.round((m.read / m.recipients) * 100) : 0;
  return (
    <span className="pm-read" title={w('pmReadOf', { r: number(m.read), n: number(m.recipients) })}>
      <span className="pm-bar"><i style={{ width: `${pct}%` }} /></span>
      <span className="ltr">{pct}%</span>
    </span>
  );
}

export function PortalMessagesPage() {
  const w = usePortalText();
  const { t, number, lang } = useI18n();
  const { can } = useAuth();
  const docs = useDocs();
  const audience = useAudienceText();
  useDocument(w('pmTab'), 'mail');
  const [view, setView] = useState<View>('all');
  const [q, setQ] = useState('');
  const [selected, setSelected] = useState<number | null>(null);
  const [sending, setSending] = useState<'announcement' | 'message' | null>(null);
  const waiting = usePortalCounts(can('portal.requests')).data?.pending ?? 0;
  const mayWrite = can('portal.messages');

  const list = useQuery({
    queryKey: ['portal-messages'],
    queryFn: () => api.get<Page<PortalMessage>>('/portal-messages', { per_page: 200 }).then((r) => r.data),
  });
  const all = list.data ?? [];
  const rows = useMemo(() => {
    const words = plain(q).split(' ').filter(Boolean);
    return all.filter((m) => (view === 'all' || m.kind === view) && words.every((x) => plain(`${m.title} ${m.body} ${m.audience.engineer?.full_name ?? ''}`).includes(x)));
  }, [all, view, q]);
  const chosen = rows.find((m) => m.id === selected) ?? rows[0] ?? null;
  const count = (v: View) => all.filter((m) => v === 'all' || m.kind === v).length;

  const columns: Column<PortalMessage>[] = [
    { key: 'date', label: w('pmDate'), width: '15%', ltr: true, text: (m) => m.created_at, render: (m) => ymdhm(m.created_at) },
    { key: 'kind', label: w('pmKind'), width: '11%', text: (m) => w(m.kind === 'announcement' ? 'pmKindAnn' : 'pmKindMsg'), render: (m) => kindChip(m.kind, w) },
    { key: 'title', label: w('pmTitle'), width: '26%', bold: true, text: (m) => m.title, render: (m) => <Highlight text={m.title} q={q} /> },
    { key: 'to', label: w('pmTo'), width: '20%', text: (m) => audience(m.audience), render: (m) => audience(m.audience) },
    { key: 'by', label: w('pmBy'), width: '11%', text: (m) => m.sent_by?.name ?? '', render: (m) => m.sent_by?.name ?? '' },
    { key: 'reach', label: w('pmReach'), width: '7%', ltr: true, text: (m) => String(m.recipients), render: (m) => number(m.recipients) },
    { key: 'read', label: w('pmRead'), width: '10%', text: (m) => String(m.read), render: (m) => <ReadBar m={m} /> },
  ];
  const grid = useGrid('portal-messages', columns);
  const exporter = useGridExport<PortalMessage>();
  const source = () => ({ title: w('pmTab'), fileName: lang === 'en' ? 'portal-messages' : 'نامەکانی-پۆرتاڵ', subtitle: q, grid, total: rows.length, rows: async () => rows });
  useShortcut(keys.plain('F5'), () => void list.refetch());
  const views: [View, IconName, string][] = [['all', 'list', w('pmAll')], ['announcement', 'bell', w('pmAnnouncements')], ['message', 'mail', w('pmPersonal')]];

  return (
    <>
      <Ribbon>
        <RibbonGroup label={w('pmGroup')} icon="send">
          <RibbonButton changes icon="bell" tone="amber" label={w('pmNewAnn')} onClick={() => setSending('announcement')} disabled={!mayWrite} />
          <RibbonButton changes icon="mail" tone="blue" label={w('pmNewMsg')} onClick={() => setSending('message')} disabled={!mayWrite} />
        </RibbonGroup>
        <RibbonGroup label={w('pnRequestsGroup')} icon="list">
          <RibbonButton icon="list" tone="blue" label={w('pnInbox')} badge={waiting || undefined} onClick={() => docs.open(PORTAL_PATHS.requests)} disabled={!can('portal.requests')} />
          <RibbonButton icon="key" tone="amber" label={w('paAccounts')} onClick={() => docs.open(PORTAL_PATHS.accounts)} disabled={!can('portal.accounts')} />
          <RibbonButton icon="mail" tone="violet" label={w('pmMessages')} pressed />
        </RibbonGroup>
        <RibbonGroup label={t('reports')} icon="chart">
          <RibbonButton icon="chart" tone="violet" label={w('psSummary')} onClick={() => docs.open(PORTAL_PATHS.summary)} />
        </RibbonGroup>
        <ExportRibbonGroup exporter={exporter} source={source} total={rows.length} />
        <RibbonGroup label={t('data')}>
          <RibbonButton icon="refresh" label={t('rbRefresh')} onClick={() => void list.refetch()} shortcut="F5" />
        </RibbonGroup>
      </Ribbon>
      <StatusText>{number(rows.length)} {w('pmWords')}</StatusText>

      <Pane width={236}>
        <PaneTitle>{w('prViews')}</PaneTitle>
        <div style={{ padding: '0 6px' }} className="col">
          {views.map(([v, icon, label]) => <NavItem key={v} icon={icon} label={label} count={number(count(v))} active={view === v} onClick={() => setView(v)} />)}
        </div>
      </Pane>

      <ListFrame
        search={<SearchBox value={q} onValue={setQ} placeholder={`${w('pmSearch')}  (Ctrl+F)`} width={340} />}
        fetching={list.isFetching}
        total={rows.length}
        exporter={exporter}
        source={source}
        grid={grid}
        pager={{ page: 1, lastPage: 1, perPage: Math.max(rows.length, 1), onPage: () => {} }}
        table={{ label: w('pmTab'), rows, rowKey: (m) => m.id, selected: chosen?.id ?? null, onSelect: (m) => setSelected(m.id), onOpen: () => {}, loading: list.isLoading, empty: t('noResults') }}
      />

      <Pane width={340} side="end">
        {chosen ? (
          <div className="col" style={{ minHeight: 0, flex: 1 }}>
            <div className="pr-head">
              <div className="row" style={{ gap: 8 }}>{kindChip(chosen.kind, w)}<span className="grow" /><span className="muted small ltr">{ymdhm(chosen.created_at)}</span></div>
              <b style={{ fontSize: 15 }}>{chosen.title}</b>
              <span className="muted small">{w('pmTo')}: {audience(chosen.audience)} · {w('pmBy')}: {chosen.sent_by?.name}</span>
            </div>
            <div className="pr-body"><div className="pm-body">{chosen.body}</div></div>
            <div className="pm-stats">
              <div><span>{w('pmReach')}</span><b>{number(chosen.recipients)}</b></div>
              <div><span>{w('pmRead')}</span><b>{w('pmReadOf', { r: number(chosen.read), n: number(chosen.recipients) })}</b></div>
              <ReadBar m={chosen} />
            </div>
          </div>
        ) : <div className="empty">{w('pmSelect')}</div>}
      </Pane>

      {sending && <SendDialog kind={sending} onClose={() => setSending(null)} />}
    </>
  );
}

/**
 * Write an announcement (everyone, a branch or a rank) or a message to one
 * engineer; `engineer` fixes who it goes to (from the engineer's portal window).
 */
export function SendDialog({ kind, engineer, onClose }: { kind: 'announcement' | 'message'; engineer?: { id: number; keu_id: number; full_name: string }; onClose: () => void }) {
  const w = usePortalText();
  const { t, number } = useI18n();
  const lookups = useLookups();
  const toast = useToast();
  const qc = useQueryClient();
  const announce = kind === 'announcement';
  const [to, setTo] = useState<'all' | 'branch' | 'rank'>('all');
  const [branch, setBranch] = useState('');
  const [rank, setRank] = useState('');
  const [who, setWho] = useState<{ id: number; ref: EngineerRef } | null>(engineer ? { id: engineer.id, ref: engineer } : null);
  const [title, setTitle] = useState('');
  const [body, setBody] = useState('');
  const [busy, setBusy] = useState(false);
  const [asking, setAsking] = useState(false);

  const audience: Audience = announce
    ? { to, branch_id: to === 'branch' ? Number(branch) || null : null, rank_id: to === 'rank' ? Number(rank) || null : null }
    : { to: 'engineer', engineer: who ? { id: who.id, keu_id: who.ref.keu_id, full_name: who.ref.full_name } : null };
  const picked = announce ? (to === 'all' || (to === 'branch' && !!branch) || (to === 'rank' && !!rank)) : !!who;
  const reach = useQuery({
    queryKey: ['portal-messages', 'reach', audience.to, audience.branch_id, audience.rank_id, audience.engineer?.id],
    enabled: picked,
    queryFn: () => {
      const id = audience.to === 'branch' ? { branch_id: audience.branch_id } : audience.to === 'rank' ? { rank_id: audience.rank_id } : audience.to === 'engineer' ? { engineer_id: audience.engineer?.id } : {};
      return api.get<Single<{ recipients: number }>>('/portal-messages/reach', { to: audience.to, ...id }).then((r) => r.data.recipients);
    },
  }).data;
  const ready = picked && title.trim() && body.trim() && (reach ?? 0) > 0;

  const send = async () => {
    setBusy(true); setAsking(false);
    try {
      await api.post('/portal-messages', { kind, to: audience.to, branch_id: audience.branch_id ?? null, rank_id: audience.rank_id ?? null, engineer_id: audience.engineer?.id ?? null, title: title.trim(), body: body.trim() });
      void qc.invalidateQueries({ queryKey: ['portal-messages'] });
      toast(w('pmSent')); onClose();
    } catch (e) { toast(e instanceof ApiError ? e.message : t('error'), 'bad'); } finally { setBusy(false); }
  };
  // Many people at once: ask first, it cannot be taken back.
  const press = () => (announce && (reach ?? 0) > 1 ? setAsking(true) : void send());

  return (
    <Dialog title={w(announce ? 'pmAnnTitle' : 'pmMsgTitle')} subtitle={engineer ? `${engineer.keu_id} · ${engineer.full_name}` : undefined}
      icon={announce ? 'bell' : 'mail'} iconTone={announce ? 'amber' : 'blue'} width={820} closeOnOverlay={false} onClose={onClose}
      footer={<><span className="grow" /><Button onClick={onClose}>{t('cancel')}</Button>
        <Button variant="primary" icon="send" busy={busy} disabled={!ready} onClick={press}>{w('pmSend')}</Button></>}>
      <div className="pm-dialog">
        <div className="col" style={{ gap: 12 }}>
          {announce ? (
            <>
              <div className="field"><label>{w('pmTo')}</label>
                <Segmented value={to} onValue={setTo} options={[{ value: 'all', label: w('pmToAll') }, { value: 'branch', label: w('pmToBranch') }, { value: 'rank', label: w('pmToRank') }]} />
              </div>
              {to === 'branch' && <SelectField label={w('pmBranch')} required value={branch} onValue={setBranch} placeholder="" options={lookups.options('branches')} />}
              {to === 'rank' && <SelectField label={w('pmRank')} required value={rank} onValue={setRank} placeholder="" options={lookups.options('engineer-ranks')} />}
            </>
          ) : (
            <EngineerSearch label={w('pmEngineer')} required value={who?.id ?? null} shown={who?.ref ?? null} disabled={!!engineer}
              onValue={(id, ref) => setWho(id && ref ? { id, ref } : null)} />
          )}
          {picked && reach !== undefined && (announce || reach === 0) && (
            reach > 0
              ? <div className="pm-reach"><Icon name="users" size={15} /><span>{w('pmReachN', { n: number(reach) })}</span></div>
              : <div className="pm-reach bad"><Icon name="alert" size={15} /><span>{w('pmNoAccount')}</span></div>
          )}
          <TextField label={w('pmTitle')} required value={title} onValue={setTitle} maxLength={80} placeholder={w('pmTitleHint')} autoFocus={!!engineer} />
          <TextArea label={w('pmText')} required value={body} onValue={setBody} rows={7} maxLength={1000} />
          <span className="muted small" style={{ marginTop: -6 }}><span className="ltr">{number(body.length)} / {number(1000)}</span></span>
        </div>
        <div className="pm-preview">
          <span className="pm-preview-label">{w('pmPreview')}</span>
          <div className="pm-phone">
            <div className="pm-note">
              <span className={`pm-note-ic ${kind}`}><Icon name={announce ? 'bell' : 'mail'} size={16} /></span>
              <div className="col grow" style={{ gap: 2, minWidth: 0 }}>
                <b>{title.trim() || w('pmTitle')}</b>
                <span className="pm-note-text">{body.trim() || '…'}</span>
                <span className="pm-note-meta">{w(announce ? 'pmKindAnn' : 'pmKindMsg')} · {w('pmNow')}</span>
              </div>
              <i className="pm-dot" />
            </div>
          </div>
        </div>
      </div>
      {asking && (
        <MessageBox kind="question" title={w('pmAnnTitle')} heading={w('pmAskAllHead', { n: number(reach ?? 0) })} width={440} onClose={() => setAsking(false)}
          buttons={[{ label: w('pmSend'), primary: true, busy, onClick: () => void send() }, { label: t('cancel'), focus: true, onClick: () => setAsking(false) }]}>
          {w('pmAskAllBody')}
        </MessageBox>
      )}
    </Dialog>
  );
}
