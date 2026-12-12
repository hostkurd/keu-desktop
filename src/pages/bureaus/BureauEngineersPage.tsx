import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { api, type Page, type Query } from '../../lib/api';
import { useAuth } from '../../lib/auth';
import { useI18n } from '../../lib/i18n';
import { useLookups } from '../../lib/lookups';
import { useSettings } from '../../lib/settings';
import type { BureauMember, BureauRef } from '../../lib/types';
import { useDocument, useShortcut, keys } from '../../shell/docs';
import { Ribbon, RibbonButton, RibbonColumn, RibbonGroup, RibbonSmall } from '../../shell/ribbon';
import { StatusText } from '../../shell/StatusText';
import { Button, Chip, SearchBox, Spinner } from '../../ui/controls';
import { LookupPicker } from '../../ui/LookupPicker';
import { BureauSearch } from '../../ui/SearchBoxes';
import { DataTable, type Column } from '../../ui/DataTable';
import { Icon } from '../../ui/Icon';
import { NavItem, Pager, Pane, PaneTitle, Toolbar } from '../../ui/layout';
import { Menu, useMenu, type MenuItem } from '../../ui/popups';
import { useEngineerDialog } from '../engineers/EngineerDialog';
import { useBureauDialog } from './BureauDialog';
import { RoleCell, WorkTimeCell, useMemberActions } from './members';

/**
 * Bureau engineers: every engineer working in a bureau, across all bureaus.
 * Add or remove engineers, make or remove a Head of Department, change part
 * time / full time. The same actions are in the bureau dialog (Members).
 */

type View = 'current' | 'heads' | 'part' | 'multi' | 'former' | 'all';
type Filters = { bureau: BureauRef | null; role: string; workTime: string; field: string; workType: string };
const NO_FILTERS: Filters = { bureau: null, role: '', workTime: '', field: '', workType: '' };

export function BureauEngineersPage() {
  const { t, number } = useI18n();
  const { can } = useAuth();
  const lookups = useLookups();
  const openBureau = useBureauDialog();
  const openEngineer = useEngineerDialog();
  const actions = useMemberActions();
  const menu = useMenu();
  const searchRef = useRef<HTMLInputElement>(null);
  const { pageSize: PER_PAGE } = useSettings();
  useDocument(t('bureauEngineers'), 'users');

  const [q, setQ] = useState('');
  const [debouncedQ, setDebouncedQ] = useState('');
  const [view, setView] = useState<View>('current');
  const [filters, setFilters] = useState<Filters>(NO_FILTERS);
  const [sort, setSort] = useState('joined');
  const [page, setPage] = useState(1);
  const [selected, setSelected] = useState<number | null>(null);
  const [showFilters, setShowFilters] = useState(true);
  const [showPreview, setShowPreview] = useState(true);

  useEffect(() => {
    const id = setTimeout(() => setDebouncedQ(q.trim()), 300);
    return () => clearTimeout(id);
  }, [q]);
  useEffect(() => setPage(1), [debouncedQ, view, filters, sort]);

  const partTime = lookups.list('work-times').find((w) => w.name_en?.toLowerCase().startsWith('part'))?.id;
  const query: Query = useMemo(() => ({
    q: debouncedQ,
    sort,
    status: view === 'former' ? 'former' : view === 'all' ? 'all' : 'current',
    head: view === 'heads' ? 1 : undefined,
    multi: view === 'multi' ? 1 : undefined,
    work_time_id: view === 'part' ? partTime : filters.workTime || undefined,
    bureau_id: filters.bureau?.id,
    role_id: filters.role || undefined,
    field_id: filters.field || undefined,
    work_type_id: filters.workType || undefined,
  }), [debouncedQ, sort, view, filters, partTime]);

  const list = useQuery({
    queryKey: ['bureau-members', query, page],
    queryFn: () => api.get<Page<BureauMember>>('/bureau-members', { ...query, page, per_page: PER_PAGE }),
    placeholderData: keepPreviousData,
  });
  const rows = list.data?.data ?? [];
  const total = list.data?.meta.total ?? 0;
  const chosen = rows.find((r) => r.id === selected) ?? null;
  useEffect(() => {
    if (rows.length > 0 && !rows.some((r) => r.id === selected)) setSelected(rows[0].id);
  }, [rows, selected]);

  const columns: Column<BureauMember>[] = [
    { key: 'keu', label: 'KEU', width: '6%', bold: true, ltr: true, render: (m) => m.engineer?.keu_id },
    { key: 'name', label: t('fullName'), width: '21%', sort: 'name', render: (m) => (
      <span className="row" style={{ gap: 6 }}>
        {m.engineer?.full_name}
        {m.other_bureaus > 0 && <span className="chip mute" title={`+${m.other_bureaus} ${t('otherBureausN')}`}>+{m.other_bureaus}</span>}
        {m.engineer?.deceased && <Chip tone="bad">{t('deceasedShort')}</Chip>}
      </span>
    ) },
    { key: 'bureau', label: t('bureau'), width: '17%', sort: 'bureau', render: (m) => m.bureau && <span><span className="muted ltr">{m.bureau.keu_id}</span> · {m.bureau.name}</span> },
    { key: 'role', label: t('role'), width: '15%', render: (m) => <RoleCell m={m} /> },
    { key: 'field', label: t('field'), width: '11%', render: (m) => lookups.label('fields', m.engineer?.field_id) },
    { key: 'time', label: t('workTime'), width: '9%', render: (m) => <WorkTimeCell id={m.work_time_id} /> },
    { key: 'type', label: t('workType'), width: '10%', render: (m) => lookups.label('work-types', m.engineer?.work_type_id) || <span className="muted">—</span> },
    { key: 'from', label: t('joinedOn'), width: '10%', sort: 'joined', ltr: true, render: (m) => (m.current ? m.joined_on : <span title={`${t('leftOn')}: ${m.left_on}`}>{m.left_on}</span>) },
  ];

  const rowMenu = (m: BureauMember, x: number, y: number) => {
    setSelected(m.id);
    const extra: MenuItem[] = [
      { separator: true },
      { label: t('openEngineer'), icon: 'user', disabled: !can('engineers.view'), onSelect: () => openEngineer(m.engineer_id) },
      { label: t('openBureau'), icon: 'building', onSelect: () => openBureau(m.bureau_id, 'members') },
      { label: t('addMember'), icon: 'userplus', disabled: !actions.manage, onSelect: () => actions.edit(null, m.bureau ?? null) },
    ];
    const items = actions.items(m);
    menu.open({ x, y, head: m.engineer?.full_name, items: [...items.slice(0, 1), ...extra, ...items.slice(1)] });
  };

  useShortcut(keys.ctrl('n'), () => actions.edit(null, filters.bureau), actions.manage);
  useShortcut(keys.plain('F5'), () => void list.refetch());
  useShortcut(keys.plain('F2'), () => chosen && actions.edit(chosen), !!chosen);
  useShortcut(keys.ctrl('f'), () => { searchRef.current?.focus(); searchRef.current?.select(); });

  const filterCount = [filters.bureau, filters.role, filters.workTime, filters.field, filters.workType].filter(Boolean).length;
  const chips = ([
    filters.bureau && ['bureau', `${t('bureau')}: ${filters.bureau.name}`],
    filters.role && ['role', `${t('role')}: ${lookups.label('bureau-member-roles', Number(filters.role))}`],
    filters.workTime && ['workTime', `${t('workTime')}: ${lookups.label('work-times', Number(filters.workTime))}`],
    filters.field && ['field', `${t('field')}: ${lookups.label('fields', Number(filters.field))}`],
    filters.workType && ['workType', `${t('workType')}: ${lookups.label('work-types', Number(filters.workType))}`],
  ].filter(Boolean)) as [keyof Filters, string][];
  const can2 = actions.manage && !!chosen?.current;
  const times = lookups.list('work-times');

  return (
    <>
      <Ribbon>
        <RibbonGroup label={t('record')}>
          <RibbonButton icon="userplus" label={t('addToBureau')} onClick={() => actions.edit(null, filters.bureau)} disabled={!actions.manage} shortcut="Ctrl+N" />
          <RibbonButton icon="edit" label={t('openEdit2')} onClick={() => chosen && actions.edit(chosen)} disabled={!chosen} shortcut="Enter" />
          <RibbonButton icon="leave" tone="amber" label={t('endMembership')} onClick={() => chosen && actions.end(chosen)} disabled={!can2} />
          <RibbonButton icon="trash" tone="red" label={t('delete')} onClick={() => chosen && actions.remove(chosen)} disabled={!chosen || !actions.manage} />
        </RibbonGroup>
        <RibbonGroup label={t('headOfDept')}>
          <RibbonButton icon="crown" tone="amber" label={t('promoteHeadShort')} onClick={() => chosen && actions.promote(chosen)} disabled={!can2 || chosen?.is_head} />
          <RibbonButton icon="demote" tone="gray" label={t('demoteHeadShort')} onClick={() => chosen && actions.demote(chosen)} disabled={!can2 || !chosen?.is_head} />
        </RibbonGroup>
        <RibbonGroup label={t('workTime')}>
          <RibbonColumn>
            {times.map((w) => (
              <RibbonSmall key={w.id} icon={chosen?.work_time_id === w.id ? 'check' : 'clock'} tone={chosen?.work_time_id === w.id ? 'green' : 'gray'}
                label={lookups.label('work-times', w.id)} pressed={chosen?.work_time_id === w.id}
                onClick={() => chosen && actions.workTime(chosen, w.id)} disabled={!can2 || chosen?.work_time_id === w.id} />
            ))}
          </RibbonColumn>
        </RibbonGroup>
        <RibbonGroup label={t('selectedMember')}>
          <RibbonColumn>
            <RibbonSmall icon="user" label={t('openEngineer')} onClick={() => chosen && openEngineer(chosen.engineer_id)} disabled={!chosen || !can('engineers.view')} />
            <RibbonSmall icon="building" label={t('openBureau')} onClick={() => chosen && openBureau(chosen.bureau_id, 'members')} disabled={!chosen} />
          </RibbonColumn>
        </RibbonGroup>
        <RibbonGroup label={t('data')}>
          <RibbonButton icon="refresh" label={t('refresh')} onClick={() => void list.refetch()} shortcut="F5" />
        </RibbonGroup>
        <RibbonGroup label={t('view')}>
          <RibbonColumn>
            <RibbonSmall icon="filter" tone="blue" label={t('filterPane')} pressed={showFilters} onClick={() => setShowFilters(!showFilters)} />
            <RibbonSmall icon="eye" tone="blue" label={t('previewPane')} pressed={showPreview} onClick={() => setShowPreview(!showPreview)} />
          </RibbonColumn>
        </RibbonGroup>
      </Ribbon>
      <StatusText>{number(total)} {t('membershipsWord')}{chosen ? ` · ${t('selected')}: ${chosen.engineer?.full_name ?? ''}` : ''}</StatusText>

      {showFilters && (
        <Pane width={236}>
          <PaneTitle>{t('views')}</PaneTitle>
          <div style={{ padding: '0 6px' }} className="col">
            <NavItem icon="users" label={t('currentMembers')} active={view === 'current'} onClick={() => setView('current')} />
            <NavItem icon="crown" label={t('headsOnly')} active={view === 'heads'} onClick={() => setView('heads')} />
            <NavItem icon="clock" label={t('partTimeView')} active={view === 'part'} onClick={() => setView('part')} />
            <NavItem icon="alert" label={t('inSeveralBureaus')} active={view === 'multi'} onClick={() => setView('multi')} />
            <NavItem icon="leave" label={t('formerMembers')} active={view === 'former'} onClick={() => setView('former')} />
            <NavItem icon="list" label={t('allMemberships')} active={view === 'all'} onClick={() => setView('all')} />
          </div>
          <PaneTitle action={filterCount > 0 && <button type="button" className="small" style={{ border: 'none', background: 'none', color: 'var(--accent)', cursor: 'pointer' }} onClick={() => setFilters(NO_FILTERS)}>{t('clear')}</button>}>
            {t('filters')}
          </PaneTitle>
          <div className="col" style={{ padding: '0 12px 12px', gap: 10 }}>
            <BureauSearch label={t('bureau')} value={filters.bureau?.id ?? null} shown={filters.bureau} onValue={(_, ref) => setFilters({ ...filters, bureau: ref })} />
            <LookupPicker label={t('role')} type="bureau-member-roles" value={filters.role} onValue={(v) => setFilters({ ...filters, role: v })} emptyLabel={t('all')} />
            <LookupPicker label={t('workTime')} type="work-times" value={filters.workTime} onValue={(v) => setFilters({ ...filters, workTime: v })} emptyLabel={t('all')} disabled={view === 'part'} />
            <LookupPicker label={t('engineerField')} type="fields" value={filters.field} onValue={(v) => setFilters({ ...filters, field: v })} emptyLabel={t('all')} filter={(f) => !f.parent_id} />
            <LookupPicker label={t('workType')} type="work-types" value={filters.workType} onValue={(v) => setFilters({ ...filters, workType: v })} emptyLabel={t('all')} />
          </div>
        </Pane>
      )}

      <div className="col grow">
        <Toolbar>
          <SearchBox value={q} onValue={setQ} placeholder={`${t('searchBureauEngineers')}  (Ctrl+F)`} width={380} inputRef={searchRef} />
          {chips.map(([key, text]) => (
            <button key={key} type="button" className="chip info" onClick={() => setFilters({ ...filters, [key]: key === 'bureau' ? null : '' })} aria-label={`${t('clear')} ${text}`}>
              {text} <Icon name="x" size={11} />
            </button>
          ))}
          <span className="grow" />
          {list.isFetching && <Spinner size={16} />}
          <span className="muted small">{number(total)} {t('results')}</span>
        </Toolbar>
        <DataTable
          label={t('bureauEngineers')}
          columns={columns}
          rows={rows}
          rowKey={(m) => m.id}
          selected={selected}
          onSelect={(m) => setSelected(m.id)}
          onOpen={(m) => actions.edit(m)}
          onContextMenu={rowMenu}
          dim={(m) => !m.current}
          sort={sort}
          onSort={(s) => setSort(s.replace(/^-/, ''))}
          loading={list.isLoading}
          empty={t('noResults')}
        />
        <Pager page={page} lastPage={list.data?.meta.last_page ?? 1} perPage={PER_PAGE} total={total} onPage={setPage} />
      </div>

      {showPreview && (
        <Pane width={300} side="end">
          {chosen ? <Preview m={chosen} onEngineer={() => openEngineer(chosen.engineer_id)} onBureau={() => openBureau(chosen.bureau_id, 'members')} actions={actions} /> : <div className="empty">{t('selectARow')}</div>}
        </Pane>
      )}

      <Menu state={menu.state} onClose={menu.close} />
      {actions.dialogs}
    </>
  );
}

function Preview({ m, onEngineer, onBureau, actions }: { m: BureauMember; onEngineer: () => void; onBureau: () => void; actions: ReturnType<typeof useMemberActions> }) {
  const { t, number } = useI18n();
  const lookups = useLookups();
  const e = m.engineer;
  const facts: [string, ReactNode][] = [
    [t('bureau'), m.bureau && <button type="button" className="linkish" onClick={onBureau}>{m.bureau.keu_id} · {m.bureau.name}</button>],
    [t('role'), <RoleCell m={m} />],
    [t('workTime'), <WorkTimeCell id={m.work_time_id} />],
    [t('field'), [lookups.label('fields', e?.field_id), lookups.label('fields', e?.sub_field_id)].filter(Boolean).join(' · ')],
    [t('workType'), lookups.label('work-types', e?.work_type_id)],
    [t('joinedOn'), <span className="ltr">{m.joined_on}</span>],
    [t('leftOn'), m.current ? <Chip tone="ok">{t('currentMember')}</Chip> : <span className="ltr">{m.left_on}</span>],
    [t('phone'), e?.phone && <span className="ltr">{e.phone}</span>],
  ];
  return (
    <>
      <div className="col" style={{ padding: '20px 18px 14px', alignItems: 'center', gap: 8, borderBottom: '1px solid var(--line-2)' }}>
        <span className={`avatar ${m.is_head ? 'head' : ''}`} style={{ width: 64, height: 64, fontSize: 24 }}>{e?.full_name.slice(0, 1)}</span>
        <div style={{ fontSize: 15, fontWeight: 700, textAlign: 'center' }}>{e?.full_name}</div>
        <span className="muted small ltr">KEU {e?.keu_id}</span>
      </div>
      <dl style={{ margin: 0, padding: '12px 18px', display: 'grid', gridTemplateColumns: '86px minmax(0, 1fr)', gap: '9px 10px', fontSize: 12.5 }}>
        {facts.map(([k, v]) => (
          <div key={k} style={{ display: 'contents' }}>
            <dt className="muted">{k}</dt>
            <dd style={{ margin: 0, minWidth: 0 }}>{v || '—'}</dd>
          </div>
        ))}
      </dl>
      {m.other_bureaus > 0 && (
        <div className="dup-box" style={{ margin: '0 18px' }}>
          <span className="row small"><Icon name="alert" size={14} />{t('inSeveralBureaus')}: +{number(m.other_bureaus)} {t('otherBureausN')}</span>
        </div>
      )}
      <div style={{ padding: '14px 18px 18px', display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: 8 }}>
        {m.is_head
          ? <Button icon="demote" disabled={!actions.manage || !m.current} onClick={() => actions.demote(m)}>{t('demoteHeadShort')}</Button>
          : <Button variant="primary" icon="crown" disabled={!actions.manage || !m.current} onClick={() => actions.promote(m)}>{t('promoteHeadShort')}</Button>}
        <Button icon="user" onClick={onEngineer}>{t('openEngineer')}</Button>
      </div>
    </>
  );
}
