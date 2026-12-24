import { copyText } from '../../lib/clipboard';
import { useReportViewer } from '../reports/ReportViewer';
import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { ApiError, api, type Query } from '../../lib/api';
import { useAuth } from '../../lib/auth';
import { useI18n } from '../../lib/i18n';
import { usePayments } from '../payments/PaymentDialog';
import { useLookups } from '../../lib/lookups';
import { useSettings } from '../../lib/settings';
import type { BureauRef, ProjectRow } from '../../lib/types';
import { useDocument, useShortcut, keys } from '../../shell/docs';
import { Ribbon, RibbonButton, RibbonColumn, RibbonGroup, RibbonSmall } from '../../shell/ribbon';
import { StatusText } from '../../shell/StatusText';
import { Button, Chip, SelectField } from '../../ui/controls';
import { LookupPicker } from '../../ui/LookupPicker';
import { BureauSearch } from '../../ui/SearchBoxes';
import { useGrid, type Column } from '../../ui/DataTable';
import { describeFilters, ExportRibbonGroup, ListFrame, ListSearchBox, useListRows, useListSelection, type ListChip } from '../../ui/ListFrame';
import { useGridExport } from '../../ui/gridExport';
import { useListSearch } from '../../lib/listSearch';
import { Highlight } from '../../ui/Highlight';
import { Icon } from '../../ui/Icon';
import { NavItem, Pane, PaneTitle } from '../../ui/layout';
import { Menu, useMenu, useToast, MessageBox } from '../../ui/popups';
import { useBureauDialog } from '../bureaus/BureauDialog';
import { useProjectDialog, type ProjectSection } from './ProjectDialog';
import { TAX_KINDS, type TaxKind } from '../../lib/areaTax';
import { useSettingsDialog } from '../SettingsDialog';
import { CalculatorDialog, TaxKindChip } from './Taxes';
import { SHORT, useTaxText } from './taxText';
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
  if (Number(p.paid) > 0) return <Chip tone="warn" title={`${t('remaining')}: ${number(Number(p.remaining))} ${p.currency}`}>{t('taxPartly')}</Chip>;
  return <Chip tone="bad">{t('taxUnpaid')}</Chip>;
}

export function ProjectsPage() {
  const payments = usePayments();
  const { t, number, lang } = useI18n();
  const { can } = useAuth();
  const lookups = useLookups();
  const openProject = useProjectDialog();
  const openBureau = useBureauDialog();
  const { pageSize: PER_PAGE } = useSettings();
  const toast = useToast();
  const queryClient = useQueryClient();
  const menu = useMenu();
  const report = useReportViewer();
  const w = useTaxText();
  const openSettings = useSettingsDialog();
  const [calculator, setCalculator] = useState(false);
  useDocument(t('supervisionProjects'), 'project');

  const search = useListSearch({ storageKey: 'keu.projectSearchScope' });
  const debouncedQ = search.text;
  const [view, setView] = useState<View>('all');
  const [kind, setKind] = useState<TaxKind | ''>('');
  const [filters, setFilters] = useState<Filters>(NO_FILTERS);
  const [sort, setSort] = useState('-created_at');
  const [page, setPage] = useState(1);
  const [showFilters, setShowFilters] = useState(true);
  const [showPreview, setShowPreview] = useState(true);
  const [deleting, setDeleting] = useState<ProjectRow | null>(null);
  const [docsFor, setDocsFor] = useState<ProjectRow | null>(null);

  useEffect(() => setPage(1), [debouncedQ, view, kind, filters, sort]);

  const query: Query = useMemo(() => ({
    q: debouncedQ,
    sort,
    tax: view === 'all' ? undefined : view,
    'filter[tax_kind]': kind || undefined,
    year: filters.year || undefined,
    'filter[type_id]': filters.type || undefined,
    'filter[status_id]': filters.status || undefined,
    'filter[bureau_id]': filters.bureau?.id,
  }), [debouncedQ, sort, view, kind, filters]);

  const money = (v: string | null, c: string) => (v === null ? '—' : `${number(Number(v))} ${c}`);
  const taxText = (p: ProjectRow) => (p.tax === null || Number(p.tax) === 0 ? t('noTax') : Number(p.remaining) <= 0 ? t('taxPaid') : Number(p.paid) > 0 ? t('taxPartly') : t('taxUnpaid'));
  const iqd = (v: (p: ProjectRow) => string | null) => (p: ProjectRow) => (p.currency === 'IQD' ? Number(v(p) ?? 0) : 0);
  const allColumns: Column<ProjectRow>[] = [
    { key: 'kind', label: w('kind'), width: '18%', text: (p) => w(p.tax_kind), render: (p) => <TaxKindChip kind={p.tax_kind} /> },
    { key: 'name', label: t('projectName'), width: '21%', sort: 'name', text: (p) => p.name, render: (p) => <span className="row"><span className="project-ico"><Icon name="project" size={14} /></span><Highlight text={p.name} q={search.text} /></span> },
    { key: 'bureau', label: t('bureau'), width: '21%', text: (p) => (p.bureau ? `${p.bureau.keu_id} · ${p.bureau.name}` : ''), render: (p) => p.bureau && <span><span className="muted ltr">{p.bureau.keu_id}</span> · {p.bureau.name}</span> },
    { key: 'owner', label: t('projectOwner'), width: '16%', hidden: true, text: (p) => p.owner_name, render: (p) => <Highlight text={p.owner_name} q={search.text} /> },
    { key: 'type', label: t('type'), width: '11%', hidden: true, text: (p) => lookups.label('project-types', p.type_id), render: (p) => lookups.label('project-types', p.type_id) },
    { key: 'status', label: t('status'), width: '10%', hidden: true, text: (p) => lookups.label('project-statuses', p.status_id), render: (p) => lookups.label('project-statuses', p.status_id) },
    { key: 'location', label: t('location'), width: '14%', hidden: true, text: (p) => p.location ?? '', render: (p) => p.location ?? '' },
    { key: 'area', label: t('sizeM2'), width: '10%', ltr: true, groupable: false, text: (p) => (p.size_m2 ? Number(p.size_m2) : null), render: (p) => (p.size_m2 ? number(Number(p.size_m2)) : '—') },
    { key: 'added', label: w('added'), width: '11%', sort: 'created_at', ltr: true, hidden: true, text: (p) => p.created_at?.slice(0, 10) ?? '', render: (p) => p.created_at?.slice(0, 10) },
    { key: 'start', label: t('startDate'), width: '11%', hidden: true, sort: 'start_date', ltr: true, text: (p) => p.start_date ?? '', render: (p) => p.start_date },
    { key: 'startYear', label: t('startYear'), width: '8%', ltr: true, hidden: true, text: (p) => p.start_date?.slice(0, 4) ?? '', render: (p) => p.start_date?.slice(0, 4) ?? '' },
    { key: 'end', label: t('endDate'), width: '11%', ltr: true, hidden: true, text: (p) => p.end_date ?? '', render: (p) => p.end_date ?? '' },
    { key: 'tax', label: w('due'), width: '14%', ltr: true, bold: true, groupable: false, text: (p) => money(p.tax, p.currency), render: (p) => money(p.tax, p.currency) },
    { key: 'taxIqd', label: `${w('due')} IQD`, width: '12%', ltr: true, hidden: true, groupable: false, text: (p) => iqd((x) => x.tax)(p) || null, sum: iqd((x) => x.tax), render: (p) => (iqd((x) => x.tax)(p) ? number(iqd((x) => x.tax)(p)) : '') },
    { key: 'paidIqd', label: `${t('paidAmount')} IQD`, width: '12%', ltr: true, hidden: true, groupable: false, text: (p) => iqd((x) => x.paid)(p) || null, sum: iqd((x) => x.paid), render: (p) => (iqd((x) => x.paid)(p) ? <span className="c-green">{number(iqd((x) => x.paid)(p))}</span> : '') },
    { key: 'remainingIqd', label: `${t('remaining')} IQD`, width: '12%', ltr: true, hidden: true, groupable: false, text: (p) => iqd((x) => x.remaining)(p) || null, sum: iqd((x) => x.remaining), render: (p) => (iqd((x) => x.remaining)(p) ? <b>{number(iqd((x) => x.remaining)(p))}</b> : '') },
    { key: 'staff', label: t('rbStaff'), width: '7%', ltr: true, hidden: true, text: (p) => p.staff_count, sum: (p) => p.staff_count, render: (p) => number(p.staff_count) },
    { key: 'state', label: t('taxState'), width: '16%', text: taxText, render: (p) => <TaxChip p={p} /> },
  ];
  const grid = useGrid('projects', allColumns);
  const { list, rows, total, lastPage, loadAll } = useListRows({ queryKey: 'projects', path: '/projects', query, page, perPage: PER_PAGE, grid });
  const { selected, setSelected, chosen } = useListSelection(rows, (p) => p.id, null);
  const exporter = useGridExport<ProjectRow>();

  const openRow = (p: ProjectRow, section?: ProjectSection) => openProject(p.id, section);

  const rowMenu = (p: ProjectRow, x: number, y: number) => menu.open({
    x, y, head: p.name,
    items: [
      { label: can('supervision.edit') ? t('openEdit') : t('open'), icon: 'edit', shortcut: 'Enter', onSelect: () => openRow(p) },
      { label: t('rbStaff'), icon: 'users', onSelect: () => openRow(p, 'staff') },
      { label: t('payments'), icon: 'money', disabled: !can('payments.bureaus.view'), onSelect: () => openRow(p, 'payments') },
      { label: t('payNew'), icon: 'money', tone: 'green', disabled: !can('payments.bureaus.create') || !p.bureau, onSelect: () => p.bureau && payments.newPayment({ bureau: p.bureau, projectId: p.id, systemKey: `tax_${p.tax_kind}` }) },
      { label: t('documents'), icon: 'folder', disabled: !can('documents.projects.view'), onSelect: () => setDocsFor(p) },
      { label: t('rbReport'), icon: 'print', disabled: !can('reports.view'), onSelect: () => report('project-profile', { project: String(p.id), project__label: p.name }) },
      { separator: true },
      { label: t('rbBureau'), icon: 'building', disabled: !p.bureau, onSelect: () => openBureau(p.bureau_id) },
      { label: t('newProjectSameBureau'), icon: 'plus', disabled: !can('supervision.edit') || !p.bureau, onSelect: () => openProject('new', undefined, { bureau: p.bureau ?? undefined, kind: p.tax_kind }) },
      { separator: true },
      { label: t('copyName'), icon: 'copy', tone: 'gray', onSelect: () => { void copyText(p.name); toast(t('copied')); } },
      { separator: true },
      { label: t('delete'), icon: 'trash', danger: true, shortcut: 'Del', disabled: !can('supervision.edit'), onSelect: () => setDeleting(p) },
    ],
  });

  useShortcut(keys.ctrl('n'), () => openProject('new', undefined, { kind: kind || undefined }), can('supervision.edit'));
  useShortcut(keys.plain('F5'), () => void list.refetch());
  useShortcut(keys.plain('F2'), () => chosen && openRow(chosen), !!chosen);
  useShortcut(keys.ctrl('f'), search.focus);
  useShortcut(keys.ctrl('p'), () => exporter.print(source()));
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
  const chips: ListChip[] = ([
    filters.bureau && ['bureau', `${t('bureau')}: ${filters.bureau.name}`],
    filters.year && ['year', `${t('startYear')}: ${filters.year}`],
    filters.type && ['type', `${t('type')}: ${lookups.label('project-types', Number(filters.type))}`],
    filters.status && ['status', `${t('status')}: ${lookups.label('project-statuses', Number(filters.status))}`],
  ].filter(Boolean) as [keyof Filters, string][]).map(([key, text]) => ({ key, text, onClear: () => setFilters({ ...filters, [key]: key === 'bureau' ? null : '' }) }));
  const viewLabel: Record<View, string> = { all: t('all'), unpaid: t('taxUnpaid'), partly_paid: t('taxPartly'), paid: t('taxPaid'), none: t('noTax') };
  /** Every project of the list as filtered now, for Excel and PDF. */
  const source = () => ({
    title: [t('supervisionProjects'), kind && w(kind), viewLabel[view]].filter(Boolean).join(' · '),
    fileName: lang === 'en' ? 'projects' : 'پرۆژەکان',
    subtitle: describeFilters(t('search'), search.text, chips),
    grid, total, rows: loadAll,
  });
  const years = Array.from({ length: 10 }, (_, i) => THIS_YEAR - i);

  return (
    <>
      <Ribbon>
        <RibbonGroup label={w('newRecord')}>
          <RibbonColumn>
            {TAX_KINDS.map((k) => <RibbonSmall key={k} changes icon="plus" tone="green" label={w(SHORT[k])} onClick={() => openProject('new', undefined, { kind: k })} disabled={!can('supervision.edit')} />)}
          </RibbonColumn>
        </RibbonGroup>
        <RibbonGroup label={t('record')}>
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
        <RibbonGroup label={w('taxes')}>
          <RibbonButton icon="chart" tone="green" label={w('rbCalculator')} onClick={() => setCalculator(true)} />
          {can('taxes.rates') && <RibbonButton icon="money" tone="green" label={w('rbRates')} onClick={() => openSettings('tax-rates')} />}
          <RibbonButton icon="alert" tone="red" label={t('rbTaxUnpaid')} onClick={() => setView('unpaid')} />
        </RibbonGroup>
        <RibbonGroup label={t('data')}>
          <RibbonButton icon="refresh" label={t('rbRefresh')} onClick={() => void list.refetch()} shortcut="F5" />
        </RibbonGroup>
        <ExportRibbonGroup exporter={exporter} source={source} total={total} />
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
          <PaneTitle>{w('byKind')}</PaneTitle>
          <div style={{ padding: '0 6px' }} className="col">
            <NavItem icon="list" label={w('all')} active={kind === ''} onClick={() => setKind('')} />
            {TAX_KINDS.map((k) => <NavItem key={k} icon={k === 'design' ? 'edit' : k === 'checking' ? 'check' : 'eye'} label={w(k)} active={kind === k} onClick={() => setKind(k)} />)}
          </div>
          <PaneTitle>{w('byPayment')}</PaneTitle>
          <div style={{ padding: '0 6px' }} className="col">
            <NavItem icon="list" label={w('all')} active={view === 'all'} onClick={() => setView('all')} />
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

      <ListFrame
        search={<ListSearchBox search={search} placeholder={t('searchProjects')} width={340} />}
        chips={chips}
        fetching={list.isFetching}
        total={total}
        exporter={exporter}
        source={source}
        grid={grid}
        pager={{ page, lastPage, perPage: PER_PAGE, onPage: setPage }}
        table={{
          label: t('supervisionProjects'), rows, rowKey: (p) => p.id, selected, onSelect: (p) => setSelected(p.id), onOpen: (p) => openRow(p),
          onContextMenu: rowMenu, sort, onSort: setSort, loading: list.isLoading, empty: t('noResults'),
        }}
      />

      {showPreview && (
        <Pane width={300} side="end">
          {chosen ? <Preview row={chosen} onOpen={(s) => openRow(chosen, s)} onBureau={() => openBureau(chosen.bureau_id)} /> : <div className="empty">{t('selectARow')}</div>}
        </Pane>
      )}

      {calculator && <CalculatorDialog onClose={() => setCalculator(false)} onNew={can('supervision.edit') ? (k, area) => { setCalculator(false); openProject('new', undefined, { kind: k, area }); } : undefined} />}
      <Menu state={menu.state} onClose={menu.close} />
      {docsFor && <FileManagerDialog owner={{ owner: 'project', id: docsFor.id, name: docsFor.name, no: docsFor.id }} onClose={() => setDocsFor(null)} />}
      {deleting && (
        <MessageBox kind="warning" title={t('deleteProject')} onClose={() => setDeleting(null)}
          buttons={[{ label: t('delete'), onClick: () => void remove(), primary: true }, { label: t('cancel'), onClick: () => setDeleting(null), focus: true }]}>
          <p>{t('confirmDelete')}</p>
          <p><b>{deleting.name}</b></p>
          <p className="muted small">{t('deleteProjectKeeps')}</p>
        </MessageBox>
      )}
    </>
  );
}

function Preview({ row, onOpen, onBureau }: { row: ProjectRow; onOpen: (section?: ProjectSection) => void; onBureau: () => void }) {
  const w = useTaxText();
  const { t, number } = useI18n();
  const lookups = useLookups();
  const money = (v: string | null, c: string) => <span className="ltr">{v === null ? '—' : `${number(Number(v))} ${c}`}</span>;
  const facts: [string, ReactNode][] = [
    [t('bureau'), row.bureau && <button type="button" className="linkish" onClick={onBureau}>{row.bureau.keu_id} · {row.bureau.name}</button>],
    [t('projectOwner'), row.owner_name],
    [t('location'), row.location],
    [t('type'), lookups.label('project-types', row.type_id)],
    [t('sizeM2'), row.size_m2 && <span className="ltr">{number(Number(row.size_m2))}</span>],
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
        <div className="row"><b className="grow">{w(row.tax_kind)}</b><TaxChip p={row} /></div>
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
