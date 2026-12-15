import { useListFilter } from '../../lib/listFilter';
import { useConnection } from '../../lib/connection';
import { copyText } from '../../lib/clipboard';
import { useReportViewer } from '../reports/ReportViewer';
import { useEffect, useMemo, useRef, useState } from 'react';
import { keepPreviousData, useQuery, useQueryClient } from '@tanstack/react-query';
import { ApiError, api, type Page, type Query, type Single } from '../../lib/api';
import { useAuth } from '../../lib/auth';
import { useI18n } from '../../lib/i18n';
import { usePayments } from '../payments/PaymentDialog';
import { useLookups } from '../../lib/lookups';
import type { Engineer, EngineerRow, Membership, Payment } from '../../lib/types';
import { useFieldsDialog } from '../FieldsDialog';
import { useFees } from '../fees/EngineerFees';
import { BureauHistoryDialog } from '../bureaus/BureauHistory';
import { useEngineerDialog } from './EngineerDialog';
import { useSettings } from '../../lib/settings';
import { useDocs, useDocument, useShortcut, keys } from '../../shell/docs';
import { Ribbon, RibbonButton, RibbonColumn, RibbonGroup, RibbonSmall } from '../../shell/ribbon';
import { StatusText } from '../../shell/StatusText';
import { Button, Chip, SearchBox, Segmented, Spinner } from '../../ui/controls';
import { LookupPicker } from '../../ui/LookupPicker';
import { DataTable, useGrid, type Column } from '../../ui/DataTable';
import { useGridExport } from '../../ui/gridExport';
import { Icon } from '../../ui/Icon';
import { Avatar, NavItem, Pager, Pane, PaneTitle, Toolbar } from '../../ui/layout';
import { Menu, useMenu, useToast, MessageBox } from '../../ui/popups';
import { Highlight } from '../../ui/Highlight';
import { FileManagerDialog } from '../documents/FileManager';
import { SEARCH_SCOPES, exactKeu, searchParams, type SearchScope } from '../../lib/search';

type View = 'all' | 'living' | 'deceased' | 'blacklisted';
type Filters = { branch: string; field: string; rank: string; gender: string };
const NO_FILTERS: Filters = { branch: '', field: '', rank: '', gender: '' };
const SCOPE_KEY = 'keu.engineerSearchScope';
const SCOPE_LABEL = { all: 'searchInAll', keu: 'searchInKeu', name: 'searchInName', phone: 'searchInPhone', id: 'searchInId' } as const;
const SCOPE_PLACEHOLDER = { all: 'searchEngineers', keu: 'searchPhKeu', name: 'searchPhName', phone: 'searchPhPhone', id: 'searchPhId' } as const;
const SCOPE_ICON = { all: 'search', keu: 'idcard', name: 'user', phone: 'phone', id: 'shield' } as const;

export function EngineersPage() {
  const payments = usePayments();
  const openFields = useFieldsDialog();
  const fees = useFees();
  const [history, setHistory] = useState<EngineerRow | null>(null);
  const [docsFor, setDocsFor] = useState<EngineerRow | null>(null);
  const { t, number, lang } = useI18n();
  const { can } = useAuth();
  const lookups = useLookups();
  const { open } = useDocs();
  const openEngineer = useEngineerDialog();
  const searchRef = useRef<HTMLInputElement>(null);
  const { pageSize: PER_PAGE } = useSettings();
  const toast = useToast();
  const queryClient = useQueryClient();
  const menu = useMenu();
  const report = useReportViewer();
  useDocument(t('engineers'), 'users');

  const [q, setQ] = useState('');
  const [debouncedQ, setDebouncedQ] = useState('');
  const [scope, setScopeState] = useState<SearchScope>(() => (SEARCH_SCOPES as string[]).includes(localStorage.getItem(SCOPE_KEY) ?? '') ? localStorage.getItem(SCOPE_KEY) as SearchScope : 'all');
  const setScope = (s: SearchScope) => { setScopeState(s); localStorage.setItem(SCOPE_KEY, s); searchRef.current?.focus(); };
  const [view, setView] = useState<View>('living');
  const [filters, setFilters] = useState<Filters>(NO_FILTERS);
  // From the dashboard: a chart bar opens the list filtered (living engineers, no search).
  useListFilter('engineers', (f) => { setQ(''); setView('living'); setFilters({ ...NO_FILTERS, ...f }); setShowFilters(true); });
  const [sort, setSort] = useState('-keu_id');
  const [page, setPage] = useState(1);
  const [selected, setSelected] = useState<number | null>(null);
  const [showFilters, setShowFilters] = useState(true);
  const [showPreview, setShowPreview] = useState(true);
  const [deleting, setDeleting] = useState<EngineerRow | null>(null);

  useEffect(() => {
    const id = setTimeout(() => setDebouncedQ(q.trim()), 300);
    return () => clearTimeout(id);
  }, [q]);
  useEffect(() => setPage(1), [debouncedQ, scope, view, filters, sort]);

  const query: Query = useMemo(() => ({
    ...searchParams(debouncedQ, scope),
    sort,
    deceased: view === 'living' ? false : view === 'deceased' ? true : undefined,
    'filter[blacklisted]': view === 'blacklisted' ? 1 : undefined,
    'filter[branch_id]': filters.branch,
    'filter[field_id]': filters.field,
    'filter[rank_id]': filters.rank,
    'filter[gender]': filters.gender,
  }), [debouncedQ, scope, sort, view, filters]);

  // Grouped: the whole filtered list in one request (as Excel does), otherwise one page.
  const [grouped, setGrouped] = useState(false);
  const list = useQuery({
    queryKey: ['engineers', query, grouped ? 'all' : page],
    queryFn: async (): Promise<Page<EngineerRow>> => {
      if (!grouped) return api.get<Page<EngineerRow>>('/engineers', { ...query, page, per_page: PER_PAGE });
      const r = await api.get<{ data: EngineerRow[]; meta: { total: number } }>('/engineers/export', query);
      return { data: r.data, meta: { page: 1, per_page: r.data.length, total: r.meta.total, last_page: 1 } } as Page<EngineerRow>;
    },
    placeholderData: keepPreviousData,
  });
  const rows = list.data?.data ?? [];
  const total = list.data?.meta.total ?? 0;
  const current = rows.find((r) => r.id === selected) ?? null;

  // An exact KEU number comes first (the server puts it there): mark it and select it.
  const exact = exactKeu(debouncedQ, scope);
  const exactRow = exact !== null && rows[0]?.keu_id === exact && page === 1 ? rows[0] : null;
  useEffect(() => {
    if (exactRow) setSelected(exactRow.id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [exactRow?.id]);
  useEffect(() => {
    if (rows.length > 0 && !rows.some((r) => r.id === selected)) setSelected(rows[0].id);
  }, [rows, selected]);

  const status = (e: EngineerRow) =>
    e.deceased ? <Chip tone="mute">{t('deceased')}</Chip> : e.blacklisted ? <Chip tone="bad">{t('blacklisted')}</Chip> : <Chip tone="ok">{t('active')}</Chip>;

  const statusText = (e: EngineerRow) => (e.deceased ? t('deceased') : e.blacklisted ? t('blacklisted') : t('active'));
  const allColumns: Column<EngineerRow>[] = [
    { key: 'keu', label: t('keuId'), width: '9%', sort: 'keu_id', bold: true, text: (e) => e.keu_id, render: (e) => e.keu_id },
    { key: 'name', label: t('fullName'), width: '27%', sort: 'full_name', text: (e) => e.full_name, render: (e) => <span className="row"><Avatar name={e.full_name} size={26} /><span><Highlight text={e.full_name} q={scope === 'all' || scope === 'name' ? debouncedQ : ''} />{e === exactRow && <span className="exact-tag">{t('searchExactKeu')}</span>}</span></span> },
    { key: 'rank', label: t('rank'), width: '14%', groupable: true, text: (e) => lookups.label('engineer-ranks', e.rank_id), render: (e) => lookups.label('engineer-ranks', e.rank_id) },
    { key: 'branch', label: t('branch'), width: '11%', groupable: true, text: (e) => lookups.label('branches', e.branch_id), render: (e) => lookups.label('branches', e.branch_id) },
    { key: 'field', label: t('field'), width: '14%', groupable: true, text: (e) => lookups.label('fields', e.field_id), render: (e) => lookups.label('fields', e.field_id) },
    { key: 'subField', label: t('subField'), width: '12%', groupable: true, hidden: true, text: (e) => lookups.label('fields', e.sub_field_id), render: (e) => lookups.label('fields', e.sub_field_id) },
    { key: 'gender', label: t('gender'), width: '8%', groupable: true, hidden: true, text: (e) => (e.gender === 1 ? t('male') : e.gender === 2 ? t('female') : ''), render: (e) => (e.gender === 1 ? t('male') : e.gender === 2 ? t('female') : '') },
    { key: 'phone', label: t('phone'), width: '13%', ltr: true, text: (e) => e.phone ?? '', render: (e) => <Highlight text={e.phone} q={scope === 'all' || scope === 'phone' ? debouncedQ.replace(/\s+/g, '') : ''} /> },
    { key: 'status', label: t('status'), width: '12%', groupable: true, text: statusText, render: status },
  ];
  const grid = useGrid('engineers', allColumns);
  useEffect(() => setGrouped(grid.grouped), [grid.grouped]);
  const columns = grid.columns;

  const openRow = (e: EngineerRow) => openEngineer(e.id);
  const chosen = current;

  const exporter = useGridExport<EngineerRow>();
  const viewLabel: Record<View, string> = { living: t('livingEngineers'), all: t('allEngineers'), deceased: t('deceased'), blacklisted: t('blacklisted') };
  /** Every row of the list as filtered now (one request, the API stops at 50,000), for Excel and PDF. */
  const source = () => ({
    title: `${t('engineers')} · ${viewLabel[view]}`,
    fileName: lang === 'en' ? 'engineers' : 'ئەندازیاران',
    subtitle: [debouncedQ && `${t('search')}: ${debouncedQ}`, ...chips.map((c) => c.text)].filter(Boolean).join(' · '),
    grid,
    total,
    rows: async () => (grid.grouped ? rows : (await api.get<{ data: EngineerRow[] }>('/engineers/export', query)).data),
  });

  const remove = async () => {
    if (!deleting) return;
    try {
      await api.delete(`/engineers/${deleting.id}`);
      toast(t('deleted'));
      setDeleting(null);
      await queryClient.invalidateQueries({ queryKey: ['engineers'] });
    } catch (e) {
      toast(e instanceof ApiError ? e.message : t('error'), 'bad');
    }
  };

  const rowMenu = (e: EngineerRow, x: number, y: number) => menu.open({
    x, y, head: `${e.keu_id} · ${e.full_name}`,
    items: [
      { label: can('engineers.edit') ? t('openEdit') : t('open'), icon: 'edit', shortcut: 'Enter', onSelect: () => openRow(e) },
      { label: t('newPaymentFor'), icon: 'money', tone: 'green', onSelect: () => payments.newPayment({ engineer: { id: e.id, ref: { keu_id: e.keu_id, full_name: e.full_name } } }), disabled: !can('payments.engineers.create') },
      { label: t('feeTitle'), icon: 'calendar', tone: 'blue', onSelect: () => fees.engineer({ id: e.id, ref: { keu_id: e.keu_id, full_name: e.full_name } }), disabled: !can('payments.engineers.view') },
      { label: t('feePromoteDots'), icon: 'promote', tone: 'green', onSelect: () => fees.promote({ id: e.id, ref: { keu_id: e.keu_id, full_name: e.full_name } }), disabled: !can('engineers.edit') || !can('payments.engineers.create') || e.deceased },
      { label: t('documents'), icon: 'folder', tone: 'amber', onSelect: () => setDocsFor(e), disabled: !can('documents.engineers.view') },
      { label: t('bureauHistory'), icon: 'clock', tone: 'violet', onSelect: () => setHistory(e), disabled: !can('bureaus.view') },
      { label: t('rbReport'), icon: 'print', tone: 'blue', onSelect: () => report('engineer-profile', { engineer: String(e.id), engineer__label: e.full_name, engineer__no: String(e.keu_id) }), disabled: !can('reports.view') },
      { separator: true },
      { label: t('copyKeu'), icon: 'copy', tone: 'gray', shortcut: 'Ctrl+C', onSelect: () => { void copyText(String(e.keu_id)); toast(t('copied')); } },
      { label: t('copyName'), icon: 'copy', tone: 'gray', onSelect: () => { void copyText(e.full_name); toast(t('copied')); } },
      { separator: true },
      { label: t('delete'), icon: 'trash', danger: true, shortcut: 'Del', disabled: !can('engineers.delete'), onSelect: () => setDeleting(e) },
    ],
  });

  useShortcut(keys.ctrl('n'), () => openEngineer('new'), can('engineers.create'));
  useShortcut(keys.plain('F5'), () => void list.refetch());
  useShortcut(keys.plain('F2'), () => chosen && openRow(chosen), !!chosen);
  useShortcut(keys.ctrl('f'), () => { searchRef.current?.focus(); searchRef.current?.select(); });
  useShortcut(keys.ctrl('p'), () => exporter.print(source()));
  useShortcut(keys.plain('Delete'), () => chosen && setDeleting(chosen), can('engineers.delete') && !!chosen);
  useShortcut((e) => (e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'c' && !window.getSelection()?.toString() && (document.activeElement?.tagName === 'TABLE'), () => {
    if (chosen) { void copyText(String(chosen.keu_id)); toast(t('copied')); }
  });

  const filterCount = Object.values(filters).filter(Boolean).length;
  const chips: { key: keyof Filters; text: string }[] = [
    filters.branch && { key: 'branch' as const, text: `${t('branch')}: ${lookups.label('branches', Number(filters.branch))}` },
    filters.field && { key: 'field' as const, text: `${t('field')}: ${lookups.label('fields', Number(filters.field))}` },
    filters.rank && { key: 'rank' as const, text: `${t('rank')}: ${lookups.label('engineer-ranks', Number(filters.rank))}` },
    filters.gender && { key: 'gender' as const, text: `${t('gender')}: ${filters.gender === '1' ? t('male') : t('female')}` },
  ].filter(Boolean) as { key: keyof Filters; text: string }[];

  return (
    <>
      <Ribbon>
        <RibbonGroup label={t('record')}>
          <RibbonButton icon="userplus" label={t('rbAdd')} onClick={() => openEngineer('new')} disabled={!can('engineers.create')} shortcut="Ctrl+N" />
          <RibbonButton icon="edit" label={t('rbEdit')} onClick={() => chosen && openRow(chosen)} disabled={!chosen} shortcut="Enter" />
          <RibbonButton icon="trash" tone="red" label={t('rbDelete')} onClick={() => chosen && setDeleting(chosen)} disabled={!chosen || !can('engineers.delete')} shortcut="Del" />
        </RibbonGroup>
        <RibbonGroup label={t('selectedEngineer')}>
          <RibbonButton icon="money" tone="green" label={t('rbPayment')} onClick={() => chosen && payments.newPayment({ engineer: { id: chosen.id, ref: { keu_id: chosen.keu_id, full_name: chosen.full_name } } })} disabled={!chosen || !can('payments.engineers.create')} />
          <RibbonButton icon="calendar" tone="blue" label={t('rbFees')} onClick={() => chosen && fees.engineer({ id: chosen.id, ref: { keu_id: chosen.keu_id, full_name: chosen.full_name } })} disabled={!chosen || !can('payments.engineers.view')} />
          <RibbonButton icon="promote" tone="green" label={t('rbPromote')} onClick={() => chosen && fees.promote({ id: chosen.id, ref: { keu_id: chosen.keu_id, full_name: chosen.full_name } })} disabled={!chosen || chosen.deceased || !can('engineers.edit') || !can('payments.engineers.create')} />
          <RibbonColumn>
            <RibbonSmall icon="copy" label={t('copyKeu')} onClick={() => chosen && copyText(String(chosen.keu_id))} disabled={!chosen} />
            <RibbonSmall icon="copy" label={t('copyName')} onClick={() => chosen && copyText(chosen.full_name)} disabled={!chosen} />
            <RibbonSmall icon="phone" label={t('copyPhone')} onClick={() => chosen?.phone && copyText(chosen.phone)} disabled={!chosen?.phone} />
          </RibbonColumn>
        </RibbonGroup>
        <RibbonGroup label={t('data')}>
          <RibbonButton icon="refresh" label={t('rbRefresh')} onClick={() => void list.refetch()} shortcut="F5" />
        </RibbonGroup>
        <RibbonGroup label={t('exportGroup')}>
          <RibbonButton icon="excel" tone="green" label={exporter.busy === 'excel' ? t('loading') : t('rbExcel')} onClick={() => exporter.excel(source())} disabled={!!exporter.busy || total === 0} />
          <RibbonButton icon="pdf" tone="red" label={exporter.busy === 'pdf' ? t('loading') : t('rbPdf')} onClick={() => exporter.pdf(source())} disabled={!!exporter.busy || total === 0} />
          <RibbonButton icon="print" tone="blue" label={t('rbPrintList')} onClick={() => exporter.print(source())} disabled={!!exporter.busy || total === 0} shortcut="Ctrl+P" />
        </RibbonGroup>
        <RibbonGroup label={t('view')}>
          <RibbonColumn>
            <RibbonSmall icon="filter" tone="blue" label={t('rbFilters')} pressed={showFilters} onClick={() => setShowFilters(!showFilters)} />
            <RibbonSmall icon="eye" tone="blue" label={t('rbPreview')} pressed={showPreview} onClick={() => setShowPreview(!showPreview)} />
          </RibbonColumn>
        </RibbonGroup>
        <RibbonGroup label={t('lookups')}>
          <RibbonButton icon="grad" tone="violet" label={t('rbFields')} onClick={() => openFields()} />
          <RibbonButton icon="money" tone="green" label={t('rbPrices')} onClick={() => fees.prices()} />
        </RibbonGroup>
        <RibbonGroup label={t('reports')}>
          <RibbonButton icon="chart" tone="amber" label={t('rbReport')} onClick={() => open('/reports')} disabled={!can('reports.view')} />
          <RibbonButton icon="users" tone="red" label={t('rbOwing')} onClick={() => fees.owing()} disabled={!can('payments.engineers.view')} />
        </RibbonGroup>
      </Ribbon>
      <StatusText>{number(total)} {t('engineers')}{chosen ? ` · ${t('selected')}: ${chosen.keu_id}` : ''}</StatusText>

      {showFilters && (
        <Pane width={236}>
          <PaneTitle>{t('views')}</PaneTitle>
          <div style={{ padding: '0 6px' }} className="col">
            <NavItem icon="users" label={t('livingEngineers')} active={view === 'living'} onClick={() => setView('living')} />
            <NavItem icon="list" label={t('allEngineers')} active={view === 'all'} onClick={() => setView('all')} />
            <NavItem icon="clock" label={t('deceased')} active={view === 'deceased'} onClick={() => setView('deceased')} />
            <NavItem icon="alert" label={t('blacklisted')} active={view === 'blacklisted'} onClick={() => setView('blacklisted')} />
          </div>
          <PaneTitle action={filterCount > 0 && <button type="button" className="small" style={{ border: 'none', background: 'none', color: 'var(--accent)', cursor: 'pointer' }} onClick={() => setFilters(NO_FILTERS)}>{t('clear')}</button>}>
            {t('filters')}
          </PaneTitle>
          <div className="col" style={{ padding: '0 12px 12px', gap: 10 }}>
            <LookupPicker label={t('branch')} type="branches" value={filters.branch} onValue={(v) => setFilters({ ...filters, branch: v })} emptyLabel={t('all')} />
            <LookupPicker label={t('field')} type="fields" value={filters.field} onValue={(v) => setFilters({ ...filters, field: v })} emptyLabel={t('all')} filter={(e) => !e.parent_id} />
            <LookupPicker label={t('rank')} type="engineer-ranks" value={filters.rank} onValue={(v) => setFilters({ ...filters, rank: v })} emptyLabel={t('all')} />
            <div className="field">
              <span>{t('gender')}</span>
              <Segmented label={t('gender')} value={filters.gender} onValue={(v) => setFilters({ ...filters, gender: v })} options={[{ value: '', label: t('all') }, { value: '1', label: t('male') }, { value: '2', label: t('female') }]} />
            </div>
          </div>
        </Pane>
      )}

      <div className="col grow">
        <Toolbar>
          <SearchBox value={q} onValue={setQ} placeholder={`${t(SCOPE_PLACEHOLDER[scope])}  (Ctrl+F)`} width={380} inputRef={searchRef}
            onEnter={() => { if (exactRow) openRow(exactRow); }}
            scope={{ label: t(SCOPE_LABEL[scope]), title: t('searchScopeTip'), onOpen: (b) => {
              const r = b.getBoundingClientRect();
              const rtl = document.documentElement.dir === 'rtl';
              menu.open({ x: rtl ? r.right : r.left, y: r.bottom + 4, head: t('searchIn'), items: SEARCH_SCOPES.map((s) => ({
                label: <span className="row" style={{ gap: 8 }}>{t(SCOPE_LABEL[s])}{s === scope && <Icon name="check" size={13} />}</span>,
                icon: SCOPE_ICON[s], tone: 'blue' as const, onSelect: () => setScope(s),
              })) });
            } }} />
          {chips.map((c) => (
            <button key={c.key} type="button" className="chip info" onClick={() => setFilters({ ...filters, [c.key]: '' })} aria-label={`${t('clear')} ${c.text}`}>
              {c.text} <Icon name="x" size={11} />
            </button>
          ))}
          <span className="grow" />
          {list.isFetching && <Spinner size={16} />}
          <span className="muted small">{number(total)} {t('results')}</span>
          <Button size="sm" icon="excel" onClick={() => exporter.excel(source())} busy={exporter.busy === 'excel'} disabled={total === 0}>Excel</Button>
          <Button size="sm" icon="pdf" onClick={() => exporter.pdf(source())} busy={exporter.busy === 'pdf'} disabled={total === 0}>PDF</Button>
        </Toolbar>
        <DataTable
          label={t('engineers')}
          grid={grid}
          total={total}
          columns={columns}
          rows={rows}
          rowKey={(e) => e.id}
          selected={selected}
          onSelect={(e) => setSelected(e.id)}
          onOpen={openRow}
          rowClass={(e) => (e === exactRow ? 'exact' : undefined)}
          onContextMenu={rowMenu}
          sort={sort}
          onSort={setSort}
          loading={list.isLoading}
          dim={(e) => e.deceased}
          empty={t('noResults')}
        />
        {!grid.grouped && <Pager page={page} lastPage={list.data?.meta.last_page ?? 1} perPage={PER_PAGE} total={total} onPage={setPage} />}
      </div>

      {showPreview && (
        <Pane width={300} side="end">
          {chosen ? <Preview row={chosen} onOpen={() => openRow(chosen)} /> : <div className="empty">{t('selectARow')}</div>}
        </Pane>
      )}

      {docsFor && <FileManagerDialog owner={{ owner: 'engineer', id: docsFor.id, name: docsFor.full_name, no: docsFor.keu_id }} onClose={() => setDocsFor(null)} />}
      {history && <BureauHistoryDialog engineerId={history.id} engineer={history} onClose={() => setHistory(null)} />}
      <Menu state={menu.state} onClose={menu.close} />
      {exporter.element}
      {deleting && (
        <MessageBox kind="warning" title={t('deleteEngineer')} onClose={() => setDeleting(null)}
          buttons={[{ label: t('delete'), onClick: remove, primary: true }, { label: t('cancel'), onClick: () => setDeleting(null), focus: true }]}>
          <p>{t('confirmDelete')}</p>
          <p><b>{deleting.keu_id} · {deleting.full_name}</b></p>
          <p className="muted small">{t('deleteKeepsHistory')}</p>
        </MessageBox>
      )}
    </>
  );
}

function Preview({ row, onOpen }: { row: EngineerRow; onOpen: () => void }) {
  const offline = useConnection().status !== 'ok';
  const paymentDialogs = usePayments();
  const { t } = useI18n();
  const { can } = useAuth();
  const lookups = useLookups();
  const { open } = useDocs();
  const detail = useQuery({
    queryKey: ['engineer', row.id],
    queryFn: () => api.get<Single<Engineer>>(`/engineers/${row.id}`).then((r) => r.data),
  });
  const bureaus = useQuery({
    queryKey: ['engineer', row.id, 'bureaus'],
    queryFn: () => api.get<Single<{ memberships: Membership[]; owned: { id: number; keu_id: number; name: string }[] }>>(`/engineers/${row.id}/bureaus`).then((r) => r.data),
    enabled: can('bureaus.view'),
  });
  const payments = useQuery({
    queryKey: ['engineer', row.id, 'payments', 'last'],
    queryFn: () => api.get<Page<Payment>>(`/engineers/${row.id}/payments`, { per_page: 1 }),
    enabled: can('payments.engineers.view'),
  });
  const e = detail.data;
  const bureau = bureaus.data?.owned[0] ?? bureaus.data?.memberships.find((m) => m.current)?.bureau ?? null;
  const last = payments.data?.data[0];

  const facts: [string, React.ReactNode][] = [
    [t('branch'), lookups.label('branches', row.branch_id)],
    [t('field'), [lookups.label('fields', row.field_id), lookups.label('fields', row.sub_field_id)].filter(Boolean).join(' · ')],
    [t('phone'), <span className="ltr">{row.phone}</span>],
    [t('university'), e ? [lookups.label('universities', e.university_id), e.graduation_year].filter(Boolean).join(' · ') : '…'],
    [t('bureau'), bureau ? <button type="button" style={{ border: 'none', background: 'none', padding: 0, color: 'var(--accent)', cursor: 'pointer' }} onClick={() => open('/bureaus')}>{bureau.keu_id} · {bureau.name}</button> : '—'],
    [t('lastPayment'), last ? <span className="ltr">{last.paid_on} · {last.receipt_no ?? '—'}</span> : '—'],
  ];

  return (
    <>
      <div className="col" style={{ padding: '20px 18px 14px', alignItems: 'center', gap: 8, borderBottom: '1px solid var(--line-2)' }}>
        <Avatar name={row.full_name} size={72} />
        <div style={{ fontSize: 16, fontWeight: 700, textAlign: 'center' }}>{row.full_name}</div>
        <div className="muted">KEU {row.keu_id}{row.rank_id ? ` · ${lookups.label('engineer-ranks', row.rank_id)}` : ''}</div>
        <div className="row" style={{ gap: 6 }}>
          {row.deceased ? <Chip>{t('deceased')}</Chip> : row.blacklisted ? <Chip tone="bad">{t('blacklisted')}</Chip> : <Chip tone="ok">{t('active')}</Chip>}
          {e?.email && <Chip tone="info">{t('hasEmail')}</Chip>}
        </div>
      </div>
      <dl style={{ margin: 0, padding: '12px 18px', display: 'grid', gridTemplateColumns: '92px minmax(0, 1fr)', gap: '9px 10px', fontSize: 12.5 }}>
        {facts.map(([k, v]) => (
          <div key={k} style={{ display: 'contents' }}>
            <dt className="muted">{k}</dt>
            <dd style={{ margin: 0, minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis' }}>{v || '—'}</dd>
          </div>
        ))}
      </dl>
      <div style={{ padding: '6px 18px 18px', display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: 8 }}>
        <Button variant="primary" icon="edit" onClick={onOpen}>{t('open')}</Button>
        <Button icon="money" onClick={() => paymentDialogs.newPayment({ engineer: { id: row.id, ref: { keu_id: row.keu_id, full_name: row.full_name } } })} disabled={offline || !can('payments.engineers.create')}>{t('payment')}</Button>
      </div>
    </>
  );
}
