import { copyText } from '../../lib/clipboard';
import { useReportViewer } from '../reports/ReportViewer';
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { keepPreviousData, useQuery, useQueryClient } from '@tanstack/react-query';
import { ApiError, api, type Page, type Query } from '../../lib/api';
import { useAuth } from '../../lib/auth';
import { useI18n } from '../../lib/i18n';
import { usePayments } from '../payments/PaymentDialog';
import { useLookups } from '../../lib/lookups';
import { useSettings } from '../../lib/settings';
import type { BureauRef, ProjectRow } from '../../lib/types';
import { useDocument, useShortcut, keys } from '../../shell/docs';
import { Ribbon, RibbonButton, RibbonColumn, RibbonGroup, RibbonSmall } from '../../shell/ribbon';
import { StatusText } from '../../shell/StatusText';
import { Button, Chip, SearchBox, SelectField, Spinner } from '../../ui/controls';
import { LookupPicker } from '../../ui/LookupPicker';
import { BureauSearch } from '../../ui/SearchBoxes';
import { DataTable, type Column } from '../../ui/DataTable';
import { Icon } from '../../ui/Icon';
import { NavItem, Pager, Pane, PaneTitle, Toolbar } from '../../ui/layout';
import { Dialog, Menu, useMenu, useToast } from '../../ui/popups';
import { useBureauDialog } from '../bureaus/BureauDialog';
import { useProjectDialog, type ProjectSection } from './ProjectDialog';
import { FileManagerDialog } from '../documents/FileManager';

type View = 'all' | 'unpaid' | 'partly_paid' | 'paid' | 'none';
type Filters = { type: string; status: string; year: string; bureau: BureauRef | null };
const NO_FILTERS: Filters = { type: '', status: '', year: '', bureau: null };
const THIS_YEAR = new Date().getFullYear();

/** The tax state of a project, as a chip. */
export function TaxChip({ p }: { p: { tax: string | null; paid: string; remaining: string | null; currency: string } }) {
  const { t, number } = useI18n();
  if (p.tax === null || Number(p.tax) === 0) return <Chip tone="mute">{t('noTax')}</Chip>;
  if (Number(p.remaining) <= 0) return <Chip tone="ok">{t('taxPaid')}</Chip>;
  if (Number(p.paid) > 0) return <Chip tone="warn" title={`${t('remaining')}: ${number(Number(p.remaining))} ${p.currency}`}>{t('subPartly')}</Chip>;
  return <Chip tone="bad">{t('subUnpaid')}</Chip>;
}

export function ProjectsPage() {
  const payments = usePayments();
  const { t, number } = useI18n();
  const { can } = useAuth();
  const lookups = useLookups();
  const openProject = useProjectDialog();
  const openBureau = useBureauDialog();
  const searchRef = useRef<HTMLInputElement>(null);
  const { pageSize: PER_PAGE } = useSettings();
  const toast = useToast();
  const queryClient = useQueryClient();
  const menu = useMenu();
  const report = useReportViewer();
  useDocument(t('supervisionProjects'), 'project');

  const [q, setQ] = useState('');
  const [debouncedQ, setDebouncedQ] = useState('');
  const [view, setView] = useState<View>('all');
  const [filters, setFilters] = useState<Filters>(NO_FILTERS);
  const [sort, setSort] = useState('-start_date');
  const [page, setPage] = useState(1);
  const [selected, setSelected] = useState<number | null>(null);
  const [showFilters, setShowFilters] = useState(true);
  const [showPreview, setShowPreview] = useState(true);
  const [deleting, setDeleting] = useState<ProjectRow | null>(null);
  const [docsFor, setDocsFor] = useState<ProjectRow | null>(null);

  useEffect(() => {
    const id = setTimeout(() => setDebouncedQ(q.trim()), 300);
    return () => clearTimeout(id);
  }, [q]);
  useEffect(() => setPage(1), [debouncedQ, view, filters, sort]);

  const query: Query = useMemo(() => ({
    q: debouncedQ,
    sort,
    tax: view === 'all' ? undefined : view,
    year: filters.year || undefined,
    'filter[type_id]': filters.type || undefined,
    'filter[status_id]': filters.status || undefined,
    'filter[bureau_id]': filters.bureau?.id,
  }), [debouncedQ, sort, view, filters]);

  const list = useQuery({
    queryKey: ['projects', query, page],
    queryFn: () => api.get<Page<ProjectRow>>('/projects', { ...query, page, per_page: PER_PAGE }),
    placeholderData: keepPreviousData,
  });
  const rows = list.data?.data ?? [];
  const total = list.data?.meta.total ?? 0;
  const chosen = rows.find((r) => r.id === selected) ?? null;
  useEffect(() => {
    if (rows.length > 0 && !rows.some((r) => r.id === selected)) setSelected(rows[0].id);
  }, [rows, selected]);

  const money = (v: string | null, c: string) => (v === null ? '—' : `${number(Number(v))} ${c}`);
  const columns: Column<ProjectRow>[] = [
    { key: 'name', label: t('projectName'), width: '33%', sort: 'name', render: (p) => <span className="row"><span className="project-ico"><Icon name="project" size={14} /></span>{p.name}</span> },
    { key: 'bureau', label: t('bureau'), width: '24%', render: (p) => p.bureau && <span><span className="muted ltr">{p.bureau.keu_id}</span> · {p.bureau.name}</span> },
    { key: 'start', label: t('startDate'), width: '13%', sort: 'start_date', ltr: true, render: (p) => p.start_date },
    { key: 'tax', label: t('supervisionTax'), width: '16%', ltr: true, bold: true, render: (p) => money(p.tax, p.currency) },
    { key: 'state', label: t('taxState'), width: '14%', render: (p) => <TaxChip p={p} /> },
  ];

  const openRow = (p: ProjectRow, section?: ProjectSection) => openProject(p.id, section);

  const rowMenu = (p: ProjectRow, x: number, y: number) => menu.open({
    x, y, head: p.name,
    items: [
      { label: can('supervision.edit') ? t('openEdit') : t('open'), icon: 'edit', shortcut: 'Enter', onSelect: () => openRow(p) },
      { label: t('rbStaff'), icon: 'users', onSelect: () => openRow(p, 'staff') },
      { label: t('payments'), icon: 'money', disabled: !can('payments.bureaus.view'), onSelect: () => openRow(p, 'payments') },
      { label: t('payNew'), icon: 'money', tone: 'green', disabled: !can('payments.bureaus.create') || !p.bureau, onSelect: () => p.bureau && payments.newPayment({ bureau: p.bureau, projectId: p.id }) },
      { label: t('documents'), icon: 'folder', disabled: !can('documents.projects.view'), onSelect: () => setDocsFor(p) },
      { label: t('rbReport'), icon: 'print', disabled: !can('reports.view'), onSelect: () => report('project-profile', { project: String(p.id), project__label: p.name }) },
      { separator: true },
      { label: t('rbBureau'), icon: 'building', disabled: !p.bureau, onSelect: () => openBureau(p.bureau_id) },
      { label: t('newProjectSameBureau'), icon: 'plus', disabled: !can('supervision.edit') || !p.bureau, onSelect: () => openProject('new', undefined, p.bureau ?? undefined) },
      { separator: true },
      { label: t('copyName'), icon: 'copy', tone: 'gray', onSelect: () => { void copyText(p.name); toast(t('copied')); } },
      { separator: true },
      { label: t('delete'), icon: 'trash', danger: true, shortcut: 'Del', disabled: !can('supervision.edit'), onSelect: () => setDeleting(p) },
    ],
  });

  useShortcut(keys.ctrl('n'), () => openProject('new'), can('supervision.edit'));
  useShortcut(keys.plain('F5'), () => void list.refetch());
  useShortcut(keys.plain('F2'), () => chosen && openRow(chosen), !!chosen);
  useShortcut(keys.ctrl('f'), () => { searchRef.current?.focus(); searchRef.current?.select(); });
  useShortcut(keys.plain('Delete'), () => chosen && setDeleting(chosen), can('supervision.edit') && !!chosen);

  const remove = async () => {
    if (!deleting) return;
    try {
      await api.delete(`/projects/${deleting.id}`);
      toast(t('deleted'));
      setDeleting(null);
      await queryClient.invalidateQueries({ queryKey: ['projects'] });
    } catch (e) {
      toast(e instanceof ApiError ? e.message : t('error'), 'bad');
    }
  };

  const filterCount = [filters.type, filters.status, filters.year, filters.bureau].filter(Boolean).length;
  const chips = ([
    filters.bureau && ['bureau', `${t('bureau')}: ${filters.bureau.name}`],
    filters.year && ['year', `${t('startYear')}: ${filters.year}`],
    filters.type && ['type', `${t('type')}: ${lookups.label('project-types', Number(filters.type))}`],
    filters.status && ['status', `${t('status')}: ${lookups.label('project-statuses', Number(filters.status))}`],
  ].filter(Boolean)) as [keyof Filters, string][];
  const years = Array.from({ length: 10 }, (_, i) => THIS_YEAR - i);

  return (
    <>
      <Ribbon>
        <RibbonGroup label={t('record')}>
          <RibbonButton icon="project" label={t('rbAdd')} onClick={() => openProject('new')} disabled={!can('supervision.edit')} shortcut="Ctrl+N" />
          <RibbonButton icon="edit" label={t('rbEdit')} onClick={() => chosen && openRow(chosen)} disabled={!chosen} shortcut="Enter" />
          <RibbonButton icon="trash" tone="red" label={t('rbDelete')} onClick={() => chosen && setDeleting(chosen)} disabled={!chosen || !can('supervision.edit')} shortcut="Del" />
        </RibbonGroup>
        <RibbonGroup label={t('selectedProject')}>
          <RibbonButton icon="users" label={t('rbStaff')} onClick={() => chosen && openRow(chosen, 'staff')} disabled={!chosen} />
          <RibbonColumn>
            <RibbonSmall icon="building" label={t('rbBureau')} onClick={() => chosen && openBureau(chosen.bureau_id)} disabled={!chosen} />
            <RibbonSmall icon="money" label={t('rbPayments')} onClick={() => chosen && openRow(chosen, 'payments')} disabled={!chosen || !can('payments.bureaus.view')} />
            <RibbonSmall icon="folder" label={t('rbDocs')} onClick={() => chosen && setDocsFor(chosen)} disabled={!chosen || !can('documents.projects.view')} />
          </RibbonColumn>
        </RibbonGroup>
        <RibbonGroup label={t('supervisionTax')}>
          <RibbonButton icon="alert" tone="red" label={t('rbTaxUnpaid')} onClick={() => setView('unpaid')} />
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
      <StatusText>{number(total)} {t('projectsWord')}{chosen ? ` · ${t('selected')}: ${chosen.name}` : ''}</StatusText>

      {showFilters && (
        <Pane width={236}>
          <PaneTitle>{t('views')}</PaneTitle>
          <div style={{ padding: '0 6px' }} className="col">
            <NavItem icon="list" label={t('allProjects')} active={view === 'all'} onClick={() => setView('all')} />
            <NavItem icon="alert" label={t('rbTaxUnpaid')} active={view === 'unpaid'} onClick={() => setView('unpaid')} />
            <NavItem icon="clock" label={t('taxPartly')} active={view === 'partly_paid'} onClick={() => setView('partly_paid')} />
            <NavItem icon="check" label={t('taxPaid')} active={view === 'paid'} onClick={() => setView('paid')} />
            <NavItem icon="x" label={t('noTax')} active={view === 'none'} onClick={() => setView('none')} />
          </div>
          <PaneTitle action={filterCount > 0 && <button type="button" className="small" style={{ border: 'none', background: 'none', color: 'var(--accent)', cursor: 'pointer' }} onClick={() => setFilters(NO_FILTERS)}>{t('clear')}</button>}>
            {t('filters')}
          </PaneTitle>
          <div className="col" style={{ padding: '0 12px 12px', gap: 10 }}>
            <BureauSearch label={t('bureau')} value={filters.bureau?.id ?? null} shown={filters.bureau} onValue={(_, ref) => setFilters({ ...filters, bureau: ref })} />
            <SelectField label={t('startYear')} value={filters.year} onValue={(v) => setFilters({ ...filters, year: v })} placeholder={t('all')}
              options={years.map((y) => ({ value: String(y), label: String(y) }))} />
            <LookupPicker label={t('type')} type="project-types" value={filters.type} onValue={(v) => setFilters({ ...filters, type: v })} emptyLabel={t('all')} />
            <LookupPicker label={t('status')} type="project-statuses" value={filters.status} onValue={(v) => setFilters({ ...filters, status: v })} emptyLabel={t('all')} />
          </div>
        </Pane>
      )}

      <div className="col grow">
        <Toolbar>
          <SearchBox value={q} onValue={setQ} placeholder={`${t('searchProjects')}  (Ctrl+F)`} width={340} inputRef={searchRef} />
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
          label={t('supervisionProjects')}
          columns={columns}
          rows={rows}
          rowKey={(p) => p.id}
          selected={selected}
          onSelect={(p) => setSelected(p.id)}
          onOpen={(p) => openRow(p)}
          onContextMenu={rowMenu}
          sort={sort}
          onSort={setSort}
          loading={list.isLoading}
          empty={t('noResults')}
        />
        <Pager page={page} lastPage={list.data?.meta.last_page ?? 1} perPage={PER_PAGE} total={total} onPage={setPage} />
      </div>

      {showPreview && (
        <Pane width={300} side="end">
          {chosen ? <Preview row={chosen} onOpen={(s) => openRow(chosen, s)} onBureau={() => openBureau(chosen.bureau_id)} /> : <div className="empty">{t('selectARow')}</div>}
        </Pane>
      )}

      <Menu state={menu.state} onClose={menu.close} />
      {docsFor && <FileManagerDialog owner={{ owner: 'project', id: docsFor.id, name: docsFor.name, no: docsFor.id }} onClose={() => setDocsFor(null)} />}
      {deleting && (
        <Dialog title={t('deleteProject')} icon="trash" iconTone="red" width={440} onClose={() => setDeleting(null)}
          footer={<><span className="grow" /><Button onClick={() => setDeleting(null)}>{t('cancel')}</Button><Button variant="danger" onClick={() => void remove()}>{t('delete')}</Button></>}>
          <p style={{ margin: 0 }}>{t('confirmDelete')}</p>
          <p style={{ margin: '8px 0 0' }}><b>{deleting.name}</b></p>
          <p className="muted small" style={{ margin: '8px 0 0' }}>{t('deleteProjectKeeps')}</p>
        </Dialog>
      )}
    </>
  );
}

function Preview({ row, onOpen, onBureau }: { row: ProjectRow; onOpen: (section?: ProjectSection) => void; onBureau: () => void }) {
  const { t, number } = useI18n();
  const lookups = useLookups();
  const money = (v: string | null, c: string) => <span className="ltr">{v === null ? '—' : `${number(Number(v))} ${c}`}</span>;
  const facts: [string, ReactNode][] = [
    [t('bureau'), row.bureau && <button type="button" className="linkish" onClick={onBureau}>{row.bureau.keu_id} · {row.bureau.name}</button>],
    [t('projectOwner'), row.owner_name],
    [t('location'), row.location],
    [t('type'), lookups.label('project-types', row.type_id)],
    [t('startDate'), <span className="ltr">{row.start_date}</span>],
    [t('endDate'), <span className="ltr">{row.end_date}</span>],
    [t('projectStaff'), `${number(row.staff_count)} ${t('engineersWord')}`],
  ];
  return (
    <>
      <div className="col" style={{ padding: '20px 18px 14px', alignItems: 'center', gap: 8, borderBottom: '1px solid var(--line-2)' }}>
        <span className="project-ico lg"><Icon name="project" size={34} /></span>
        <div style={{ fontSize: 15, fontWeight: 700, textAlign: 'center' }}>{row.name}</div>
        {row.status_id && <Chip tone={row.status_id === 1 ? 'ok' : 'mute'}>{lookups.label('project-statuses', row.status_id)}</Chip>}
      </div>
      <dl style={{ margin: 0, padding: '12px 18px', display: 'grid', gridTemplateColumns: '86px minmax(0, 1fr)', gap: '9px 10px', fontSize: 12.5 }}>
        {facts.map(([k, v]) => (
          <div key={k} style={{ display: 'contents' }}>
            <dt className="muted">{k}</dt>
            <dd style={{ margin: 0, minWidth: 0 }}>{v || '—'}</dd>
          </div>
        ))}
      </dl>
      <div style={{ margin: '0 18px', padding: 12, border: '1px solid var(--line)', borderRadius: 8, display: 'flex', flexDirection: 'column', gap: 6, fontSize: 12.5 }}>
        <div className="row"><b className="grow">{t('supervisionTax')}</b><TaxChip p={row} /></div>
        <div className="row"><span className="muted grow">{t('taxDue')}</span><span>{money(row.tax, row.currency)}</span></div>
        <div className="row"><span className="muted grow">{t('paidAmount')}</span><span className="c-green">{money(row.paid, row.currency)}</span></div>
        <div className="row"><span className="muted grow">{t('remaining')}</span><b>{money(row.remaining, row.currency)}</b></div>
      </div>
      <div style={{ padding: '14px 18px 18px', display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: 8 }}>
        <Button variant="primary" icon="edit" onClick={() => onOpen()}>{t('open')}</Button>
        <Button icon="users" onClick={() => onOpen('staff')}>{t('projectStaff')}</Button>
      </div>
    </>
  );
}
