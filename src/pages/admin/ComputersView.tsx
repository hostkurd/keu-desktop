import { useMemo, useState, type ReactNode } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { ApiError, api, type Single } from '../../lib/api';
import { useAuth } from '../../lib/auth';
import { useI18n } from '../../lib/i18n';
import { useLicense } from '../../lib/license';
import { Ribbon, RibbonButton, RibbonGroup } from '../../shell/ribbon';
import { StatusText } from '../../shell/StatusText';
import { Button, Chip, SearchBox, Spinner, TextArea, TextField } from '../../ui/controls';
import { LookupPicker } from '../../ui/LookupPicker';
import { useLookups } from '../../lib/lookups';
import { DataTable, type Column } from '../../ui/DataTable';
import { Icon } from '../../ui/Icon';
import { NavItem, Pane, PaneTitle, Toolbar } from '../../ui/layout';
import { Dialog, Menu, useMenu, useToast, MessageBox } from '../../ui/popups';
import { shortTime } from './UsersView';
import { copyText } from '../../lib/clipboard';

/** One activated computer (GET /license/devices). */
export type Computer = {
  id: number;
  /** The Windows name, as the computer reports it. */
  name: string;
  /** Display name given in Admin > Computers ("Reception desk 1"), or null. */
  label: string | null;
  branch_id: number | null;
  note: string | null;
  user: string;
  os: string;
  app_version: string;
  ip: string | null;
  machine_id: string;
  status: 'active' | 'blocked' | 'pending';
  /** When the computer asked an admin to activate it (pending only). */
  requested_at: string | null;
  blocked_reason: string | null;
  activated_at: string;
  activated_by: string | null;
  last_seen_at: string | null;
  last_staff: string | null;
  /** How it was activated. */
  activated_via: 'key' | 'code' | 'approval' | null;
  /** Active, but not used for inactive_days (90): probably no longer in use. */
  inactive: boolean;
};

/** A one-time code not used yet (the code itself is shown only when it is made). */
export type OneTimeCode = { id: number; hint: string; note: string | null; expires_at: string; created_at: string; created_by: string | null };

type DevicesAnswer = { computers: Computer[]; codes: OneTimeCode[]; counts: { used: number; pending: number; max: number | null }; inactive_days: number; /** Newest published app version (mockup 2026-12-16). */ latest_version?: string | null };

/** a < b for versions like 0.2.0. */
function olderThan(a: string, b: string): boolean {
  const pa = a.split('.').map(Number), pb = b.split('.').map(Number);
  for (let i = 0; i < 3; i++) if ((pa[i] ?? 0) !== (pb[i] ?? 0)) return (pa[i] ?? 0) < (pb[i] ?? 0);
  return false;
}

const T = {
  title: ['کۆمپیوتەرەکان', 'Computers'],
  computer: ['کۆمپیوتەر', 'Computer'],
  all: ['هەموو کۆمپیوتەرەکان', 'All computers'],
  active: ['چالاک', 'Active'],
  blocked: ['ڕاگیراو', 'Blocked'],
  pending: ['چاوەڕێ', 'Waiting'],
  approve: ['ڕەزامەندی', 'Approve'],
  reject: ['ڕەتکردنەوە', 'Reject'],
  requestedAt: ['داواکرا لە', 'Requested on'],
  approveTitle: ['ڕەزامەندی بۆ کۆمپیوتەر', 'Approve computer'],
  approveText: ['بۆ چالاککردنی ئەم کۆمپیوتەرە کلیلی مۆڵەتەکە بنووسە. کۆمپیوتەرەکە خۆکارانە دەچێتە پەنجەرەی چوونەژوورەوە.', 'Type the license key to activate this computer. It then opens the sign-in window by itself.'],
  key: ['کلیلی مۆڵەت', 'License key'],
  name: ['ناوی کۆمپیوتەر', 'Computer name'],
  user: ['بەکارهێنەری ویندۆز', 'Windows user'],
  os: ['ویندۆز', 'Windows'],
  app: ['وەشان', 'App'],
  oldVersion: ['وەشانی کۆن', 'Old version'],
  oldHint: ['هێشتا نوێ نەکراوەتەوە. نوێترین وەشان {v}ە؛ کاتێک KEU لەم کۆمپیوتەرە دادەخرێت یان دەکرێتەوە دادەمەزرێت.', 'Not updated yet. The newest version is {v}; it installs the next time KEU is closed or opened on this computer.'],
  ip: ['IP', 'IP address'],
  lastStaff: ['دوایین کارمەند', 'Last staff user'],
  lastSeen: ['دوایین بەکارهێنان', 'Last used'],
  activatedAt: ['چالاککرا لە', 'Activated on'],
  activatedBy: ['چالاککرا لەلایەن', 'Activated by'],
  machine: ['ناسنامەی ئامێر', 'Machine ID'],
  status: ['دۆخ', 'Status'],
  reason: ['هۆکار', 'Reason'],
  block: ['ڕاگرتن', 'Block'],
  unblock: ['چالاککردنەوە', 'Unblock'],
  remove: ['لابردن', 'Remove'],
  refresh: ['نوێکردنەوە', 'Refresh'],
  search: ['گەڕان بە ناو، لق، بەکارهێنەر یان IP', 'Search by name, branch, user or IP'],
  rename: ['ناونان', 'Rename'],
  detailsTitle: ['ناو و شوێنی کۆمپیوتەر', 'Computer name and place'],
  detailsText: ['ناوێک بدە بە کۆمپیوتەرەکە بۆ ئەوەی بزانیت کامەیە. ناوی ویندۆزەکەی وەک خۆی دەمێنێتەوە.', 'Give the computer a name so everyone knows which one it is. Its Windows name stays as it is.'],
  label: ['ناوی پیشاندان', 'Display name'],
  labelHint: ['بۆ نموونە: مێزی پێشوازی ١', 'For example: Reception desk 1'],
  branch: ['لق', 'Branch'],
  allBranches: ['هەموو لقەکان', 'All branches'],
  noBranch: ['بێ لق', 'No branch'],
  pcNote: ['تێبینی', 'Note'],
  pcNoteHint: ['بۆ نموونە: ژووری دارایی، نهۆمی دووەم', 'For example: Finance room, 2nd floor'],
  windowsName: ['ناوی ویندۆز', 'Windows name'],
  save: ['پاشەکەوتکردن', 'Save'],
  used: ['{used} لە {max} کۆمپیوتەر', '{used} of {max} computers'],
  usedNoMax: ['{used} کۆمپیوتەر', '{used} computers'],
  limitHint: ['ژمارەی کۆمپیوتەرەکان لە مۆڵەتەکەوە دێت (HostKurd).', 'The number of computers comes from the license (HostKurd).'],
  blockTitle: ['ڕاگرتنی کۆمپیوتەر', 'Block computer'],
  blockText: ['ئەم کۆمپیوتەرە یەکسەر لە بەرنامەکە دەردەکرێت و ناتوانێت بچێتە ژوورەوە تا چالاک دەکرێتەوە. هێشتا لە ژمارەی کۆمپیوتەرەکاندا دەژمێردرێت.', 'This computer is signed out at once and cannot sign in until it is unblocked. It still counts towards the number of computers.'],
  removeTitle: ['لابردنی کۆمپیوتەر', 'Remove computer'],
  removeText: ['کۆمپیوتەرەکە لە لیستەکە لادەبرێت و شوێنەکەی بۆ کۆمپیوتەرێکی تر بەتاڵ دەبێت. ئەگەر دووبارە بەکاربهێنرێت، دەبێت دووبارە چالاک بکرێتەوە.', 'The computer is taken off the list and its place is free for another computer. To use it again, it must be activated again.'],
  inactive: ['بەکارنەهاتوو', 'Not used'],
  inactiveHint: ['زیاتر لە {days} ڕۆژە بەکارنەهاتووە؛ لەوانەیە ئیتر بەکارنەیەت. دەتوانیت لایببەیت بۆ ئەوەی شوێنەکەی بەتاڵ بێت.', 'Not used for more than {days} days; it may no longer be in use. You can remove it to free its place.'],
  via: ['چالاککرا بە', 'Activated with'],
  viaKey: ['کلیلی مۆڵەت', 'License key'],
  viaCode: ['کۆدی یەکجاری', 'One-time code'],
  viaApproval: ['ڕەزامەندی بەڕێوەبەر', 'Approval by an admin'],
  codes: ['کۆدی یەکجاری', 'One-time codes'],
  newCode: ['کۆدی نوێ', 'New code'],
  newCodeTitle: ['کۆدی یەکجاریی نوێ', 'New one-time code'],
  newCodeText: ['کۆدێک دروست دەکرێت کە تەنها یەک کۆمپیوتەر چالاک دەکات و دوای {hours} کاتژمێر بەسەردەچێت. کلیلی مۆڵەت لای خۆت دەمێنێتەوە.', 'Makes a code that activates one computer and expires after {hours} hours. The license key stays with you.'],
  note: ['تێبینی (بۆ کام کۆمپیوتەر)', 'Note (which computer it is for)'],
  make: ['دروستکردن', 'Make code'],
  codeReady: ['ئەم کۆدە لەسەر کۆمپیوتەرە نوێیەکە بنووسە، لە پەنجەرەی «چالاککردنی ئەم کۆمپیوتەرە». تەنها ئێستا پیشان دەدرێت.', 'Type this code on the new computer, in the "Activate this computer" window. It is shown only now.'],
  expires: ['بەسەردەچێت لە', 'Expires'],
  copy: ['لەبەرگرتنەوە', 'Copy'],
  copied: ['لەبەرگیرایەوە', 'Copied'],
  cancelCode: ['هەڵوەشاندنەوەی کۆد', 'Cancel code'],
  noCodes: ['هیچ کۆدێکی کراوە نییە', 'No open codes'],
  close: ['داخستن', 'Close'],
  thisPc: ['ئەم کۆمپیوتەرە', 'This computer'],
  details: ['وردەکاری', 'Details'],
  done: ['پاشەکەوت کرا', 'Saved'],
} as const;
type K = keyof typeof T;

export function ComputersView({ nav }: { nav: ReactNode }) {
  const { lang, number } = useI18n();
  const x = (k: K, vars: Record<string, string | number> = {}) =>
    Object.entries(vars).reduce<string>((s, [key, v]) => s.replace(`{${key}}`, String(v)), T[k][lang === 'ku' ? 0 : 1]);
  const manage = useAuth().can('license.manage');
  const license = useLicense().data;
  const toast = useToast();
  const menu = useMenu();
  const queryClient = useQueryClient();
  const list = useQuery({ queryKey: ['license-devices'], queryFn: () => api.get<Single<DevicesAnswer>>('/license/devices').then((r) => r.data) });
  const [status, setStatus] = useState<'all' | 'active' | 'blocked' | 'pending' | 'inactive' | 'old'>(() => 'all');
  const [making, setMaking] = useState(false);
  const [note, setNote] = useState('');
  const [made, setMade] = useState<{ code: string; expires_at: string; note: string | null } | null>(null);
  const makeCode = async () => {
    setBusy(true);
    try {
      const r = await api.post<Single<{ code: string; expires_at: string; note: string | null }>>('/license/codes', { note: note.trim() || null });
      setMaking(false);
      setMade(r.data);
      await refresh();
    } catch (err) {
      toast(err instanceof ApiError ? err.message : String(err), 'bad');
    } finally {
      setBusy(false);
    }
  };
  const [q, setQ] = useState('');
  const lookups = useLookups();
  const branchName = (id: number | null) => (id ? lookups.label('branches', id) : '');
  const [branch, setBranch] = useState<number | 'none' | null>(null);
  const [editing, setEditing] = useState<Computer | null>(null);
  const [form, setForm] = useState({ label: '', branch_id: '', note: '' });
  const startEdit = (c: Computer) => { setForm({ label: c.label ?? '', branch_id: c.branch_id ? String(c.branch_id) : '', note: c.note ?? '' }); setEditing(c); };
  const saveDetails = async () => {
    if (!editing) return;
    setBusy(true);
    try {
      await api.put(`/license/devices/${editing.id}/details`, { label: form.label.trim() || null, branch_id: form.branch_id ? Number(form.branch_id) : null, note: form.note.trim() || null });
      setEditing(null);
      await refresh();
      toast(x('done'));
    } catch (err) {
      toast(err instanceof ApiError ? (err.field('branch_id') ?? err.message) : String(err), 'bad');
    } finally {
      setBusy(false);
    }
  };
  const [selected, setSelected] = useState<number | null>(null);
  const [blocking, setBlocking] = useState<Computer | null>(null);
  const [removing, setRemoving] = useState<Computer | null>(null);
  const [approving, setApproving] = useState<Computer | null>(null);
  const [key, setKey] = useState('');
  const [keyError, setKeyError] = useState('');
  const [busy, setBusy] = useState(false);
  const startApprove = (c: Computer) => { setKey(''); setKeyError(''); setApproving(c); };
  const approve = async () => {
    if (!approving) return;
    setBusy(true);
    setKeyError('');
    try {
      await api.post(`/license/devices/${approving.id}/approve`, { license_key: key.trim() });
      setApproving(null);
      await refresh();
      toast(x('done'));
    } catch (err) {
      setKeyError(err instanceof ApiError ? (err.field('license_key') ?? err.message) : String(err));
    } finally {
      setBusy(false);
    }
  };
  const [reason, setReason] = useState('');

  const all = useMemo(() => list.data?.computers ?? [], [list.data]);
  const codes = list.data?.codes ?? [];
  const latest = list.data?.latest_version ?? null;
  const isOld = (c: Computer) => latest !== null && c.status === 'active' && olderThan(c.app_version, latest);
  const inactiveDays = list.data?.inactive_days ?? 90;
  const rows = useMemo(() => {
    const needle = q.trim().toLowerCase();
    return all.filter((c) => (status === 'all' || (status === 'inactive' ? c.inactive : status === 'old' ? isOld(c) : c.status === status))
      && (branch === null || (branch === 'none' ? c.branch_id === null : c.branch_id === branch))
      && (!needle || [c.name, c.label ?? '', c.note ?? '', branchName(c.branch_id), c.user, c.ip ?? '', c.last_staff ?? ''].some((v) => v.toLowerCase().includes(needle))));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [all, status, q, branch, lookups]);
  const branchIds = [...new Set(all.map((c) => c.branch_id).filter((b): b is number => b !== null))].sort((a, b) => branchName(a).localeCompare(branchName(b)));
  const chosen = all.find((c) => c.id === selected) ?? null;
  const used = list.data?.counts.used ?? license?.computers?.used ?? all.length;
  const max = list.data?.counts.max ?? license?.computers?.max ?? null;
  const usedText = max !== null ? x('used', { used: number(used), max: number(max) }) : x('usedNoMax', { used: number(used) });

  const refresh = async () => {
    await Promise.all([queryClient.invalidateQueries({ queryKey: ['license-devices'] }), queryClient.invalidateQueries({ queryKey: ['license'] })]);
  };
  const act = async (_c: Computer | null, change: () => Promise<unknown>) => {
    try {
      await change();
      await refresh();
      toast(x('done'));
    } catch (err) {
      toast(err instanceof ApiError ? err.message : String(err), 'bad');
    }
  };

  const columns: Column<Computer>[] = [
    { key: 'name', label: x('name'), width: '22%', render: (c) => (
      <span className="row" style={{ gap: 8, minWidth: 0 }}>
        <Icon name="monitor" size={15} className={c.status === 'blocked' ? 'c-red' : 'c-blue'} />
        {/* The display name, with the Windows name under it; the Windows name alone when there is none. */}
        <span className="col" style={{ minWidth: 0, gap: 0, lineHeight: 1.3 }}>
          {c.label ? <b className="ellipsis">{c.label}</b> : <b><bdi dir="ltr">{c.name}</bdi></b>}
          {c.label && <span className="muted" style={{ fontSize: 11 }}><bdi dir="ltr">{c.name}</bdi></span>}
        </span>
      </span>
    ) },
    { key: 'branch', label: x('branch'), width: '12%', render: (c) => (c.branch_id ? branchName(c.branch_id) : <span className="muted">—</span>) },
    { key: 'user', label: x('user'), width: '11%', render: (c) => <span className="ltr">{c.user}</span> },
    { key: 'app', label: x('app'), width: '7%', render: (c) => isOld(c)
      ? <span className="ltr row" style={{ gap: 4, color: '#b54708', fontWeight: 600 }} title={x('oldHint', { v: latest ?? '' })}><Icon name="alert" size={13} />{c.app_version}</span>
      : <span className="ltr">{c.app_version}</span> },
    { key: 'ip', label: x('ip'), width: '12%', render: (c) => <span className="ltr">{c.ip ?? '—'}</span> },
    { key: 'staff', label: x('lastStaff'), width: '13%', render: (c) => c.last_staff ?? <span className="muted">—</span> },
    { key: 'seen', label: x('lastSeen'), width: '13%', render: (c) => <span className="ltr">{shortTime(c.last_seen_at) || '—'}</span> },
    { key: 'status', label: x('status'), width: '10%', render: (c) => <StatusChip c={c} x={x} /> },
  ];

  const rowMenu = (c: Computer, px: number, py: number) => {
    setSelected(c.id);
    menu.open({ x: px, y: py, head: c.label ?? c.name, items: c.status === 'pending' ? [
      { label: x('approve'), icon: 'check', tone: 'green', disabled: !manage, onSelect: () => startApprove(c) },
      { label: x('reject'), icon: 'x', tone: 'red', disabled: !manage, onSelect: () => void act(c, () => api.delete(`/license/devices/${c.id}`)) },
    ] : [
      { label: x('rename'), icon: 'edit', disabled: !manage, onSelect: () => startEdit(c) },
      c.status === 'active'
        ? { label: x('block'), icon: 'pause', tone: 'red', disabled: !manage, onSelect: () => { setReason(''); setBlocking(c); } }
        : { label: x('unblock'), icon: 'check', tone: 'green', disabled: !manage, onSelect: () => void act(c, () => api.put(`/license/devices/${c.id}`, { status: 'active' })) },
      { label: x('remove'), icon: 'trash', tone: 'red', disabled: !manage, onSelect: () => setRemoving(c) },
    ] });
  };

  return (
    <>
      <Ribbon>
        <RibbonGroup label={x('computer')}>
          {chosen?.status === 'pending' ? (
            <>
              <RibbonButton icon="check" tone="green" label={x('approve')} disabled={!manage} onClick={() => startApprove(chosen)} />
              <RibbonButton icon="x" tone="red" label={x('reject')} disabled={!manage} onClick={() => void act(chosen, () => api.delete(`/license/devices/${chosen.id}`))} />
            </>
          ) : chosen?.status === 'blocked'
            ? <RibbonButton icon="check" tone="green" label={x('unblock')} disabled={!manage} onClick={() => void act(chosen, () => api.put(`/license/devices/${chosen.id}`, { status: 'active' }))} />
            : <RibbonButton icon="pause" tone="red" label={x('block')} disabled={!chosen || !manage} onClick={() => { setReason(''); setBlocking(chosen); }} />}
          {chosen?.status !== 'pending' && <RibbonButton icon="trash" tone="red" label={x('remove')} disabled={!chosen || !manage} onClick={() => setRemoving(chosen)} />}
          {chosen?.status !== 'pending' && <RibbonButton icon="edit" label={x('rename')} disabled={!chosen || !manage} onClick={() => chosen && startEdit(chosen)} />}
        </RibbonGroup>
        <RibbonGroup label={x('codes')}>
          <RibbonButton icon="key" label={x('newCode')} disabled={!manage} onClick={() => { setNote(''); setMaking(true); }} />
        </RibbonGroup>
        <RibbonGroup label={x('title')}>
          <RibbonButton icon="refresh" label={x('refresh')} onClick={() => void refresh()} shortcut="F5" />
        </RibbonGroup>
      </Ribbon>
      <StatusText>{x('title')} · {usedText}</StatusText>

      <Pane width={236}>
        {nav}
        <PaneTitle>{x('status')}</PaneTitle>
        <div style={{ padding: '0 6px' }} className="col">
          {all.some((c) => c.status === 'pending') && (
            <NavItem icon="clock" label={x('pending')} count={<span className="c-amber" style={{ fontWeight: 700 }}>{number(all.filter((c) => c.status === 'pending').length)}</span>} active={status === 'pending'} onClick={() => setStatus('pending')} />
          )}
          <NavItem icon="monitor" label={x('all')} count={number(all.length)} active={status === 'all'} onClick={() => setStatus('all')} />
          <NavItem icon="check" label={x('active')} count={number(all.filter((c) => c.status === 'active').length)} active={status === 'active'} onClick={() => setStatus('active')} />
          <NavItem icon="pause" label={x('blocked')} count={number(all.filter((c) => c.status === 'blocked').length)} active={status === 'blocked'} onClick={() => setStatus('blocked')} />
          {all.some(isOld) && (
            <NavItem icon="download" label={x('oldVersion')} count={<span className="c-amber" style={{ fontWeight: 700 }}>{number(all.filter(isOld).length)}</span>} active={status === 'old'} onClick={() => setStatus('old')} />
          )}
          {all.some((c) => c.inactive) && (
            <NavItem icon="clock" label={x('inactive')} count={number(all.filter((c) => c.inactive).length)} active={status === 'inactive'} onClick={() => setStatus('inactive')} />
          )}
        </div>
        {branchIds.length > 0 && (
          <>
            <PaneTitle>{x('branch')}</PaneTitle>
            <div style={{ padding: '0 6px' }} className="col">
              <NavItem icon="building" label={x('allBranches')} count={number(all.length)} active={branch === null} onClick={() => setBranch(null)} />
              {branchIds.map((id) => (
                <NavItem key={id} icon="building" label={branchName(id)} count={number(all.filter((c) => c.branch_id === id).length)} active={branch === id} onClick={() => setBranch(id)} />
              ))}
              {all.some((c) => c.branch_id === null) && (
                <NavItem icon="building" label={x('noBranch')} count={number(all.filter((c) => c.branch_id === null).length)} active={branch === 'none'} onClick={() => setBranch('none')} />
              )}
            </div>
          </>
        )}
        {manage && (
          <>
            <PaneTitle>{x('codes')}</PaneTitle>
            <div className="col" style={{ padding: '0 12px', gap: 6 }}>
              {codes.length === 0 && <div className="muted small">{x('noCodes')}</div>}
              {codes.map((code) => (
                <div key={code.id} className="row small" style={{ gap: 8, padding: '6px 8px', border: '1px solid var(--line)', borderRadius: 6 }}>
                  <Icon name="key" size={14} className="c-blue" />
                  <span className="grow" style={{ minWidth: 0 }}>
                    <span className="ltr" style={{ fontFamily: 'Consolas, monospace', fontWeight: 600 }}>••••-{code.hint}</span>
                    {code.note && <span className="muted"> · {code.note}</span>}
                    <div className="muted">{x('expires')} <span className="ltr">{shortTime(code.expires_at)}</span></div>
                  </span>
                  <button type="button" className="icon-btn" title={x('cancelCode')} aria-label={x('cancelCode')}
                    onClick={() => void act(null, () => api.delete(`/license/codes/${code.id}`))}><Icon name="x" size={14} /></button>
                </div>
              ))}
            </div>
          </>
        )}
        <div style={{ margin: '14px 12px', padding: 12, border: '1px solid var(--line)', borderRadius: 8, background: 'var(--panel, #fff)' }}>
          <div className="row" style={{ gap: 8, fontWeight: 700 }}><Icon name="monitor" size={16} className="c-blue" />{usedText}</div>
          {max !== null && (
            <div style={{ height: 6, borderRadius: 3, background: 'var(--line-2)', marginTop: 8, overflow: 'hidden' }}>
              <div style={{ width: `${Math.min(100, (used / Math.max(1, max)) * 100)}%`, height: '100%', background: used >= max ? '#d92d20' : '#0b5cad' }} />
            </div>
          )}
          <div className="muted small" style={{ marginTop: 8 }}>{x('limitHint')}</div>
        </div>
      </Pane>

      <div className="col grow">
        <Toolbar>
          <SearchBox value={q} onValue={setQ} placeholder={x('search')} width={340} />
          <span className="grow" />
          {list.isFetching && <Spinner size={16} />}
          <span className="muted small">{number(rows.length)}</span>
        </Toolbar>
        <DataTable label={x('title')} columns={columns} rows={rows} rowKey={(c) => c.id} selected={selected} onSelect={(c) => setSelected(c.id)}
          onContextMenu={rowMenu} loading={list.isLoading} dim={(c) => c.status === 'blocked'} empty="—" />
      </div>

      <Pane width={300} side="end">
        {chosen ? <ComputerPreview c={chosen} x={x} inactiveDays={number(inactiveDays)} branch={branchName(chosen.branch_id)} onRename={manage && chosen.status !== 'pending' ? () => startEdit(chosen) : undefined} /> : <div className="empty">—</div>}
      </Pane>

      <Menu state={menu.state} onClose={menu.close} />
      {blocking && (
        <MessageBox kind="warning" title={x('blockTitle')} width={480} onClose={() => setBlocking(null)}
          buttons={[{ label: x('block'), onClick: () => { const c = blocking; setBlocking(null); void act(c, () => api.put(`/license/devices/${c.id}`, { status: 'blocked', reason: reason.trim() || null })); }, primary: true }, { label: lang === 'ku' ? 'پاشگەزبوونەوە' : 'Cancel', onClick: () => setBlocking(null), focus: true }]}>
          <p><b>{blocking.label ?? <bdi dir="ltr">{blocking.name}</bdi>}</b> <span className="muted ltr">{blocking.user} · {blocking.ip}</span></p>
          <p>{x('blockText')}</p>
          <TextField label={x('reason')} value={reason} onValue={setReason} />
        </MessageBox>
      )}
      {approving && (
        <Dialog title={x('approveTitle')} icon="monitor" iconTone="green" width={480} closeOnOverlay={false} onClose={() => setApproving(null)}
          footer={<><span className="grow" /><Button onClick={() => setApproving(null)}>{lang === 'ku' ? 'پاشگەزبوونەوە' : 'Cancel'}</Button>
            <Button variant="primary" icon="check" busy={busy} disabled={key.trim().length < 8} onClick={() => void approve()}>{x('approve')}</Button></>}>
          <dl style={{ margin: 0, display: 'grid', gridTemplateColumns: '130px minmax(0, 1fr)', gap: '6px 10px', fontSize: 12.5, padding: '10px 12px', border: '1px solid var(--line)', borderRadius: 8 }}>
            {([[x('name'), approving.name], [x('user'), approving.user], [x('os'), approving.os], [x('ip'), approving.ip ?? '—'], [x('requestedAt'), shortTime(approving.requested_at)]] as [string, string][]).map(([k, v]) => (
              <div key={k} style={{ display: 'contents' }}><dt className="muted">{k}</dt><dd style={{ margin: 0 }} className="ltr">{v}</dd></div>
            ))}
          </dl>
          <p style={{ margin: '12px 0' }}>{x('approveText')}</p>
          <TextField label={x('key')} value={key} onValue={setKey} ltr error={keyError} autoFocus />
        </Dialog>
      )}
      {making && (
        <Dialog title={x('newCodeTitle')} icon="key" iconTone="blue" width={460} onClose={() => setMaking(false)}
          footer={<><span className="grow" /><Button onClick={() => setMaking(false)}>{lang === 'ku' ? 'پاشگەزبوونەوە' : 'Cancel'}</Button>
            <Button variant="primary" icon="key" busy={busy} onClick={() => void makeCode()}>{x('make')}</Button></>}>
          <p style={{ margin: '0 0 12px' }}>{x('newCodeText', { hours: number(24) })}</p>
          <TextField label={x('note')} value={note} onValue={setNote} autoFocus />
        </Dialog>
      )}
      {made && (
        <Dialog title={x('newCodeTitle')} icon="key" iconTone="green" width={460} closeOnOverlay={false} onClose={() => setMade(null)}
          footer={<><span className="grow" /><Button variant="primary" onClick={() => setMade(null)}>{x('close')}</Button></>}>
          <div className="col" style={{ alignItems: 'center', gap: 10, padding: '6px 0 4px' }}>
            <div className="ltr" style={{ fontFamily: 'Consolas, monospace', fontSize: 30, fontWeight: 700, letterSpacing: 4, padding: '10px 18px', border: '1px dashed var(--line)', borderRadius: 8, userSelect: 'all' }}>{made.code}</div>
            <div className="row small" style={{ gap: 10 }}>
              <span className="muted">{x('expires')} <span className="ltr">{shortTime(made.expires_at)}</span></span>
              <Button size="sm" icon="copy" onClick={() => copyText(made.code).then(() => toast(x('copied')), (e) => toast(String(e), 'bad'))}>{x('copy')}</Button>
            </div>
            {made.note && <div className="muted small">{made.note}</div>}
          </div>
          <p style={{ margin: '12px 0 0' }}>{x('codeReady')}</p>
        </Dialog>
      )}
      {editing && (
        <Dialog title={x('detailsTitle')} subtitle={<bdi dir="ltr">{editing.name}</bdi>} icon="monitor" iconTone="blue" width={500} closeOnOverlay={false} onClose={() => setEditing(null)}
          onKeyDown={(e) => { if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') { e.preventDefault(); void saveDetails(); } }}
          footer={<><span className="grow" /><Button onClick={() => setEditing(null)}>{lang === 'ku' ? 'پاشگەزبوونەوە' : 'Cancel'}</Button>
            <Button variant="primary" icon="check" shortcut="Ctrl+S" busy={busy} onClick={() => void saveDetails()}>{x('save')}</Button></>}>
          <p style={{ margin: '0 0 12px' }}>{x('detailsText')}</p>
          <div className="col" style={{ gap: 12 }}>
            <TextField label={x('label')} value={form.label} onValue={(v) => setForm((f) => ({ ...f, label: v }))} placeholder={x('labelHint')} maxLength={100} autoFocus />
            <LookupPicker label={x('branch')} type="branches" value={form.branch_id} onValue={(v) => setForm((f) => ({ ...f, branch_id: v }))} />
            <TextArea label={x('pcNote')} value={form.note} onValue={(v) => setForm((f) => ({ ...f, note: v }))} placeholder={x('pcNoteHint')} maxLength={500} rows={3} />
          </div>
        </Dialog>
      )}
      {removing && (
        <MessageBox kind="warning" title={x('removeTitle')} width={480} onClose={() => setRemoving(null)}
          buttons={[{ label: x('remove'), onClick: () => { const c = removing; setRemoving(null); void act(c, () => api.delete(`/license/devices/${c.id}`)); }, primary: true }, { label: lang === 'ku' ? 'پاشگەزبوونەوە' : 'Cancel', onClick: () => setRemoving(null), focus: true }]}>
          <p><b>{removing.label ?? <bdi dir="ltr">{removing.name}</bdi>}</b> <span className="muted ltr">{removing.user} · {removing.ip}</span></p>
          <p>{x('removeText')}</p>
        </MessageBox>
      )}
    </>
  );
}

function StatusChip({ c, x }: { c: Computer; x: (k: K) => string }) {
  if (c.status === 'pending') return <Chip tone="warn">{x('pending')}</Chip>;
  if (c.status === 'active' && c.inactive) return <Chip tone="mute">{x('inactive')}</Chip>;
  return c.status === 'active' ? <Chip tone="ok">{x('active')}</Chip> : <Chip tone="bad">{x('blocked')}</Chip>;
}

function ComputerPreview({ c, x, inactiveDays, branch, onRename }: { c: Computer; x: (k: K, vars?: Record<string, string | number>) => string; inactiveDays: string; branch: string; onRename?: () => void }) {
  const via = c.activated_via === 'key' ? x('viaKey') : c.activated_via === 'code' ? x('viaCode') : c.activated_via === 'approval' ? x('viaApproval') : null;
  const facts: [string, ReactNode][] = [
    [x('branch'), branch],
    [x('pcNote'), c.note && <span style={{ whiteSpace: 'pre-wrap' }}>{c.note}</span>],
    [x('windowsName'), <bdi dir="ltr">{c.name}</bdi>],
    [x('user'), <span className="ltr">{c.user}</span>],
    [x('os'), <span className="ltr">{c.os}</span>],
    [x('app'), <span className="ltr">{c.app_version}</span>],
    [x('ip'), <span className="ltr">{c.ip ?? '—'}</span>],
    [x('lastStaff'), c.last_staff],
    [x('lastSeen'), <span className="ltr">{shortTime(c.last_seen_at)}</span>],
    ...(c.status === 'pending'
      ? [[x('requestedAt'), <span className="ltr">{shortTime(c.requested_at)}</span>] as [string, ReactNode]]
      : [[x('activatedAt'), <span className="ltr">{shortTime(c.activated_at)}</span>], [x('via'), via], [x('activatedBy'), c.activated_by]] as [string, ReactNode][]),
    [x('machine'), <span className="ltr" style={{ fontFamily: 'Consolas, monospace', fontSize: 11.5 }}>{c.machine_id}</span>],
    ...(c.status === 'blocked' ? [[x('reason'), c.blocked_reason] as [string, ReactNode]] : []),
  ];
  return (
    <>
      <div className="col" style={{ padding: '20px 18px 14px', alignItems: 'center', gap: 8, borderBottom: '1px solid var(--line-2)' }}>
        <span style={{ width: 56, height: 56, borderRadius: 14, background: c.status === 'blocked' ? '#fdeceb' : '#e7f0fb', color: c.status === 'blocked' ? '#b42318' : '#0b5cad', display: 'grid', placeItems: 'center' }}>
          <Icon name="monitor" size={28} />
        </span>
        <div style={{ fontSize: 15, fontWeight: 700, textAlign: 'center' }}>{c.label ?? <bdi dir="ltr">{c.name}</bdi>}</div>
        {c.label && <div className="muted small"><bdi dir="ltr">{c.name}</bdi></div>}
        <StatusChip c={c} x={x} />
        {onRename && <Button size="sm" icon="edit" onClick={onRename}>{x('rename')}</Button>}
      </div>
      {c.inactive && <div className="small" style={{ margin: '12px 18px 0', padding: '8px 10px', borderRadius: 6, background: '#fff4e5', color: '#93370d' }}>{x('inactiveHint', { days: inactiveDays })}</div>}
      <dl style={{ margin: 0, padding: '12px 18px', display: 'grid', gridTemplateColumns: '112px minmax(0, 1fr)', gap: '9px 10px', fontSize: 12.5 }}>
        {facts.map(([k, v]) => (
          <div key={k} style={{ display: 'contents' }}>
            <dt className="muted">{k}</dt>
            <dd style={{ margin: 0, minWidth: 0, overflowWrap: 'anywhere' }}>{v || '—'}</dd>
          </div>
        ))}
      </dl>
    </>
  );
}
