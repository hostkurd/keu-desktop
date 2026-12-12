import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { useQuery } from '@tanstack/react-query';
import { api, type Single } from '../../lib/api';
import { useAuth } from '../../lib/auth';
import { useI18n } from '../../lib/i18n';
import { useLookups } from '../../lib/lookups';
import type { Bureau, BureauMember } from '../../lib/types';
import { Button, Chip, SelectField, Spinner } from '../../ui/controls';
import { DataTable, type Column } from '../../ui/DataTable';
import { Icon, type IconName } from '../../ui/Icon';
import { Dialog, Menu, useMenu } from '../../ui/popups';
import { useEngineerDialog } from '../engineers/EngineerDialog';
import { BureauHistoryDialog } from './BureauHistory';
import { HeadChip, RoleCell, WorkTimeCell, useMemberActions } from './members';

/**
 * Manage the engineers of one bureau: a modal dialog opened from the bureau
 * (Members → Manage members, the bureaus list, the ribbon). The bureau's
 * fields are listed with their Head of Department; each member can be
 * promoted, demoted, switched part time / full time, ended or removed, and
 * members that need attention (field not in the bureau, public sector full
 * time, in another bureau, deceased) are flagged.
 */

type Open = (bureauId: number, memberId?: number) => void;
const ManagerContext = createContext<Open>(() => {});

export function useMembersManager() {
  return useContext(ManagerContext);
}

export function MembersManagerProvider({ children }: { children: ReactNode }) {
  const [target, setTarget] = useState<{ id: number; member?: number; n: number } | null>(null);
  const open = useCallback<Open>((id, member) => setTarget((t) => ({ id, member, n: (t?.n ?? 0) + 1 })), []);
  return (
    <ManagerContext.Provider value={open}>
      {children}
      {target && <MembersManager key={target.n} bureauId={target.id} firstMember={target.member} onClose={() => setTarget(null)} />}
    </ManagerContext.Provider>
  );
}

type View = { kind: 'all' } | { kind: 'heads' } | { kind: 'part' } | { kind: 'attention' } | { kind: 'former' } | { kind: 'field'; id: number } | { kind: 'other' };
type Warning = { icon: IconName; text: string };

function MembersManager({ bureauId, firstMember, onClose }: { bureauId: number; firstMember?: number; onClose: () => void }) {
  const { t, number, name } = useI18n();
  const { can } = useAuth();
  const lookups = useLookups();
  const menu = useMenu();
  const actions = useMemberActions();
  const openEngineer = useEngineerDialog();
  const [view, setView] = useState<View>({ kind: 'all' });
  const [q, setQ] = useState('');
  const [selected, setSelected] = useState<number | null>(firstMember ?? null);
  const [choosingHead, setChoosingHead] = useState<number | null>(null);
  const [history, setHistory] = useState<BureauMember | null>(null);

  const bureau = useQuery({
    queryKey: ['bureau', bureauId],
    queryFn: () => api.get<Single<Bureau>>(`/bureaus/${bureauId}`).then((r) => r.data),
  });
  const data = useQuery({
    queryKey: ['bureau', bureauId, 'members'],
    queryFn: () => api.get<Single<BureauMember[]>>(`/bureaus/${bureauId}/members`).then((r) => r.data),
  });
  const b = bureau.data;
  const all = data.data ?? [];
  const current = all.filter((m) => m.current);
  const fieldIds = useMemo(() => (b?.fields ?? []).map((f) => f.field_id), [b]);
  const publicId = lookups.list('work-types').find((w) => w.name_en?.toLowerCase().startsWith('public'))?.id;
  const fullId = lookups.list('work-times').find((w) => w.name_en?.toLowerCase().startsWith('full'))?.id;
  const partId = lookups.list('work-times').find((w) => w.name_en?.toLowerCase().startsWith('part'))?.id;

  const warnings = (m: BureauMember): Warning[] => {
    if (!m.current) return [];
    const w: Warning[] = [];
    const f = m.engineer?.field_id ?? null;
    if (f === null || !fieldIds.includes(f)) w.push({ icon: 'grad', text: m.is_head ? t('warnHeadField') : t('warnField') });
    if (publicId && m.engineer?.work_type_id === publicId && m.work_time_id === fullId) w.push({ icon: 'idcard', text: t('warnPublicFull') });
    if (m.other_bureaus > 0) w.push({ icon: 'building', text: `${t('warnOtherBureaus')}: ${m.other_bureaus}` });
    if (m.engineer?.deceased) w.push({ icon: 'alert', text: t('deceasedShort') });
    if (m.is_head && f !== null && current.some((o) => o.id !== m.id && o.is_head && o.engineer?.field_id === f)) w.push({ icon: 'crown', text: t('warnTwoHeads') });
    return w;
  };
  const attention = current.filter((m) => warnings(m).length > 0);
  const others = current.filter((m) => m.engineer?.field_id == null || !fieldIds.includes(m.engineer.field_id));

  const inView = (m: BureauMember) => {
    switch (view.kind) {
      case 'all': return m.current;
      case 'heads': return m.current && m.is_head;
      case 'part': return m.current && m.work_time_id === partId;
      case 'attention': return attention.includes(m);
      case 'former': return !m.current;
      case 'field': return m.current && m.engineer?.field_id === view.id;
      case 'other': return others.includes(m);
    }
  };
  const needle = q.trim();
  const rows = all.filter((m) => inView(m) && (!needle || `${m.engineer?.full_name ?? ''} ${m.engineer?.keu_id ?? ''}`.includes(needle)));
  const chosen = rows.find((m) => m.id === selected) ?? null;
  useEffect(() => {
    if (rows.length > 0 && !rows.some((m) => m.id === selected)) setSelected(rows[0].id);
  }, [rows, selected]);

  const fieldRow = view.kind === 'field' ? b?.fields.find((f) => f.field_id === view.id) : undefined;
  const viewTitle = (() => {
    switch (view.kind) {
      case 'all': return t('currentMembers');
      case 'heads': return t('headsOnly');
      case 'part': return t('partTimeView');
      case 'attention': return t('needsAttention');
      case 'former': return t('formerMembers');
      case 'field': return lookups.label('fields', view.id);
      case 'other': return t('otherFields');
    }
  })();

  const columns: Column<BureauMember>[] = [
    { key: 'keu', label: 'KEU', width: '8%', bold: true, ltr: true, render: (m) => m.engineer?.keu_id },
    { key: 'name', label: t('fullName'), width: '27%', render: (m) => {
      const w = warnings(m);
      return (
        <span className="row" style={{ gap: 6 }}>
          {m.engineer?.full_name}
          {w.length > 0 && <span className="c-amber" title={w.map((x) => x.text).join('\n')}><Icon name="alert" size={14} /></span>}
        </span>
      );
    } },
    { key: 'role', label: t('role'), width: '19%', render: (m) => <RoleCell m={m} /> },
    { key: 'field', label: t('field'), width: '13%', render: (m) => [lookups.label('fields', m.engineer?.field_id), lookups.label('fields', m.engineer?.sub_field_id)].filter(Boolean).join(' · ') },
    { key: 'time', label: t('workTime'), width: '11%', render: (m) => <WorkTimeCell id={m.work_time_id} /> },
    { key: 'type', label: t('workType'), width: '11%', render: (m) => lookups.label('work-types', m.engineer?.work_type_id) || <span className="muted">—</span> },
    { key: 'from', label: view.kind === 'former' ? t('leftOn') : t('joinedOn'), width: '11%', ltr: true, render: (m) => (m.current ? m.joined_on : m.left_on) },
  ];

  const manage = actions.manage;
  const live = manage && !!chosen?.current;
  const count = (n: number) => <span className="muted small">{number(n)}</span>;
  const nav = (key: string, icon: IconName, label: ReactNode, n: number, active: boolean, onClick: () => void, sub?: ReactNode, tone?: string) => (
    <button key={key} type="button" className={`nav ${active ? 'on' : ''}`} onClick={onClick} aria-current={active || undefined} style={{ alignItems: sub ? 'flex-start' : undefined }}>
      <Icon name={icon} size={16} className={tone} />
      <span className="grow col" style={{ gap: 2, minWidth: 0 }}>
        <span>{label}</span>
        {sub && <span className="small muted" style={{ fontWeight: 400, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{sub}</span>}
      </span>
      {count(n)}
    </button>
  );

  const workTimes = lookups.list('work-times');

  return (
    <Dialog
      title={`${t('manageMembers')}${b ? ` · ${b.name}` : ''}`}
      subtitle={b && (
        <span className="row" style={{ gap: 6 }}>
          <span>{t('bureauNo')} {b.keu_id}</span>
          <Chip tone={b.status_id === 1 ? 'ok' : 'mute'}>{lookups.label('bureau-statuses', b.status_id)}</Chip>
          <span className="muted">· {lookups.label('bureau-types', b.type_id)}</span>
        </span>
      )}
      icon="users" iconTone="violet" width={1240} height={740} bare closeOnOverlay={false} onClose={onClose}
      footer={<>
        <span className="muted small">{t('savedRightAway')}</span>
        <span className="grow" />
        <Button variant="primary" onClick={onClose}>{t('close')}</Button>
      </>}
    >
      <nav className="side-nav" style={{ width: 236 }}>
        {nav('all', 'users', t('currentMembers'), current.length, view.kind === 'all', () => setView({ kind: 'all' }))}
        {nav('heads', 'crown', t('headsOnly'), current.filter((m) => m.is_head).length, view.kind === 'heads', () => setView({ kind: 'heads' }), undefined, 'c-amber')}
        {nav('part', 'clock', t('partTimeView'), current.filter((m) => m.work_time_id === partId).length, view.kind === 'part', () => setView({ kind: 'part' }))}
        {nav('att', 'alert', t('needsAttention'), attention.length, view.kind === 'attention', () => setView({ kind: 'attention' }), undefined, attention.length ? 'c-amber' : undefined)}
        {nav('former', 'leave', t('formerMembers'), all.length - current.length, view.kind === 'former', () => setView({ kind: 'former' }))}
        <div className="nav-sep" />
        <div className="pane-title" style={{ padding: '2px 6px 4px' }}><span className="grow">{t('fields')}</span></div>
        {(b?.fields ?? []).map((f) => nav(
          `f${f.field_id}`, 'grad', lookups.label('fields', f.field_id),
          current.filter((m) => m.engineer?.field_id === f.field_id).length,
          view.kind === 'field' && view.id === f.field_id, () => setView({ kind: 'field', id: f.field_id }),
          f.head_engineer ? <><Icon name="crown" size={11} className="c-amber" /> {f.head_engineer.full_name}</> : t('noHead'),
        ))}
        {others.length > 0 && nav('other', 'alert', t('otherFields'), others.length, view.kind === 'other', () => setView({ kind: 'other' }), t('otherFieldsHint'), 'c-amber')}
      </nav>

      <div className="side-main fill" style={{ padding: '16px 20px 16px' }}>
        {bureau.isLoading || data.isLoading ? <div className="empty"><Spinner size={24} /></div> : (
          <>
            <div className="mm-stats">
              <MiniStat icon="users" label={t('currentMembers')} value={number(current.length)} />
              <MiniStat icon="crown" tone="c-amber" label={t('headsOnly')} value={`${number(b?.fields.filter((f) => f.head_engineer_id).length ?? 0)} / ${number(b?.fields.length ?? 0)}`} />
              <MiniStat icon="clock" label={workTimes.map((w) => name(w)).join(' / ')} value={workTimes.map((w) => number(current.filter((m) => m.work_time_id === w.id).length)).join(' / ')} />
              <MiniStat icon="alert" tone={attention.length ? 'c-amber' : undefined} label={t('needsAttention')} value={number(attention.length)} />
            </div>

            {fieldRow && (
              <div className="mm-head">
                <Icon name="grad" size={18} className="c-blue" />
                <b>{lookups.label('fields', fieldRow.field_id)}</b>
                <span className="grow" />
                {fieldRow.head_engineer ? <><HeadChip /><b>{fieldRow.head_engineer.full_name}</b><span className="muted ltr small">KEU {fieldRow.head_engineer.keu_id}</span></> : <span className="muted">{t('noHead')}</span>}
                <Button icon="crown" disabled={!manage} onClick={() => setChoosingHead(fieldRow.field_id)}>{fieldRow.head_engineer ? t('changeHead') : t('chooseHead')}</Button>
              </div>
            )}

            <div className="row" style={{ gap: 8, margin: '12px 0 10px', flexWrap: 'wrap' }}>
              <Button icon="userplus" variant="primary" disabled={!manage} onClick={() => actions.edit(null, b ? { id: b.id, keu_id: b.keu_id, name: b.name } : null)}>{t('addMember')}</Button>
              <span className="tb-sep" />
              {chosen?.is_head
                ? <Button icon="demote" disabled={!live} onClick={() => chosen && actions.demote(chosen)}>{t('demoteHeadShort')}</Button>
                : <Button icon="crown" disabled={!live} onClick={() => chosen && actions.promote(chosen)}>{t('promoteHeadShort')}</Button>}
              <div className="seg" role="radiogroup" aria-label={t('workTime')}>
                {workTimes.map((w) => (
                  <button key={w.id} type="button" role="radio" aria-checked={chosen?.work_time_id === w.id} className={chosen?.work_time_id === w.id ? 'on' : ''}
                    disabled={!live} onClick={() => chosen && chosen.work_time_id !== w.id && actions.workTime(chosen, w.id)}>{name(w)}</button>
                ))}
              </div>
              <Button icon="leave" disabled={!live} onClick={() => chosen && actions.end(chosen)}>{t('endMembership')}</Button>
              <Button icon="edit" disabled={!chosen} onClick={() => chosen && actions.edit(chosen)}>{t('edit')}</Button>
              <span className="grow" />
              <div className="search" style={{ width: 210 }}><Icon name="search" size={15} /><input className="input" value={q} onChange={(e) => setQ(e.target.value)} placeholder={t('search')} /></div>
            </div>

            <div className="row grow" style={{ gap: 14, minHeight: 0, alignItems: 'stretch' }}>
              <div className="col grow" style={{ minWidth: 0, minHeight: 0 }}>
                <div className="small muted" style={{ marginBottom: 6 }}>{viewTitle} · {number(rows.length)}</div>
                <div style={{ display: 'flex', flex: '1 1 auto', minHeight: 0, border: '1px solid var(--line-2)', borderRadius: 8, overflow: 'hidden' }}>
                  <DataTable columns={columns} rows={rows} rowKey={(m) => m.id} label={t('members')} dim={(m) => !m.current}
                    selected={selected} onSelect={(m) => setSelected(m.id)} onOpen={(m) => actions.edit(m)}
                    empty={t('noMembers')}
                    onContextMenu={(m, x, y) => {
                      setSelected(m.id);
                      const items = actions.items(m);
                      menu.open({ x, y, head: m.engineer?.full_name, items: [...items.slice(0, 1), { label: t('bureauHistory'), icon: 'clock', onSelect: () => setHistory(m) }, { label: t('openEngineer'), icon: 'user', disabled: !can('engineers.view'), onSelect: () => openEngineer(m.engineer_id) }, ...items.slice(1)] });
                    }} />
                </div>
              </div>
              {chosen && <Details m={chosen} warnings={warnings(chosen)} onEngineer={() => openEngineer(chosen.engineer_id)} onHistory={() => setHistory(chosen)} />}
            </div>
          </>
        )}
      </div>
      <Menu state={menu.state} onClose={menu.close} />
      {actions.dialogs}
      {history && <BureauHistoryDialog engineerId={history.engineer_id} engineer={history.engineer} onClose={() => setHistory(null)} />}
      {choosingHead !== null && (
        <ChooseHead fieldId={choosingHead} members={current.filter((m) => m.engineer?.field_id === choosingHead && !m.is_head)}
          onPick={(m) => { setChoosingHead(null); setSelected(m.id); actions.promote(m); }} onClose={() => setChoosingHead(null)} />
      )}
    </Dialog>
  );
}

function MiniStat({ icon, label, value, tone }: { icon: IconName; label: ReactNode; value: ReactNode; tone?: string }) {
  return (
    <div className="mm-stat">
      <Icon name={icon} size={18} className={tone ?? 'c-blue'} />
      <div className="col" style={{ gap: 0, minWidth: 0 }}>
        <span className="muted small">{label}</span>
        <b className="ltr" style={{ fontSize: 16, alignSelf: 'flex-start' }}>{value}</b>
      </div>
    </div>
  );
}

function Details({ m, warnings, onEngineer, onHistory }: { m: BureauMember; warnings: Warning[]; onEngineer: () => void; onHistory: () => void }) {
  const { t } = useI18n();
  const lookups = useLookups();
  const e = m.engineer;
  const facts: [string, ReactNode][] = [
    [t('role'), <RoleCell m={m} />],
    [t('workTime'), <WorkTimeCell id={m.work_time_id} />],
    [t('field'), lookups.label('fields', e?.field_id)],
    [t('subField'), lookups.label('fields', e?.sub_field_id)],
    [t('workType'), lookups.label('work-types', e?.work_type_id)],
    [t('joinedOn'), <span className="ltr">{m.joined_on}</span>],
    [t('leftOn'), m.current ? <Chip tone="ok">{t('currentMember')}</Chip> : <span className="ltr">{m.left_on}</span>],
    [t('phone'), e?.phone && <span className="ltr">{e.phone}</span>],
  ];
  return (
    <aside className="mm-details">
      <div className="col" style={{ alignItems: 'center', gap: 6, paddingBottom: 12, borderBottom: '1px solid var(--line-2)' }}>
        <span className={`avatar ${m.is_head ? 'head' : ''}`} style={{ width: 52, height: 52, fontSize: 20 }}>{e?.full_name.slice(0, 1)}</span>
        <b style={{ textAlign: 'center' }}>{e?.full_name}</b>
        <span className="muted small ltr">KEU {e?.keu_id}</span>
      </div>
      <dl style={{ margin: 0, padding: '10px 0', display: 'grid', gridTemplateColumns: '82px minmax(0, 1fr)', gap: '8px 8px', fontSize: 12.5 }}>
        {facts.map(([k, v]) => (
          <div key={k} style={{ display: 'contents' }}>
            <dt className="muted">{k}</dt>
            <dd style={{ margin: 0, minWidth: 0 }}>{v || '—'}</dd>
          </div>
        ))}
      </dl>
      {warnings.length > 0 && (
        <div className="dup-box" style={{ gap: 4 }}>
          {warnings.map((w) => <span key={w.text} className="row small" style={{ gap: 6 }}><Icon name={w.icon} size={14} />{w.text}</span>)}
        </div>
      )}
      {m.note && <p className="small muted" style={{ margin: '10px 0 0', whiteSpace: 'pre-wrap' }}>{m.note}</p>}
      <span className="grow" />
      <div className="col" style={{ gap: 6, marginTop: 10 }}>
        <Button icon="clock" onClick={onHistory}>{t('bureauHistory')}</Button>
        <Button icon="user" onClick={onEngineer}>{t('openEngineer')}</Button>
      </div>
    </aside>
  );
}

function ChooseHead({ fieldId, members, onPick, onClose }: { fieldId: number; members: BureauMember[]; onPick: (m: BureauMember) => void; onClose: () => void }) {
  const { t } = useI18n();
  const lookups = useLookups();
  const [id, setId] = useState(members[0] ? String(members[0].id) : '');
  return (
    <Dialog title={`${t('chooseHead')} · ${lookups.label('fields', fieldId)}`} icon="crown" iconTone="amber" width={460} onClose={onClose}
      footer={<><span className="grow" /><Button onClick={onClose}>{t('cancel')}</Button>
        <Button variant="primary" icon="check" disabled={!id} onClick={() => { const m = members.find((x) => String(x.id) === id); if (m) onPick(m); }}>{t('promoteHead')}</Button></>}>
      {members.length === 0 ? <p className="muted" style={{ margin: 0 }}>{t('noMembersInField')}</p> : (
        <SelectField label={t('engineer')} value={id} onValue={setId}
          options={members.map((m) => ({ value: String(m.id), label: `${m.engineer?.keu_id} · ${m.engineer?.full_name}` }))} />
      )}
    </Dialog>
  );
}
