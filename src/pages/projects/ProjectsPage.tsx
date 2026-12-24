import { useCallback, useEffect, useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { ApiError, api, type Page, type Query } from '../../lib/api';
import { TAX_KINDS, type TaxKind } from '../../lib/areaTax';
import { useAuth } from '../../lib/auth';
import { copyText } from '../../lib/clipboard';
import { useI18n } from '../../lib/i18n';
import { useListSearch } from '../../lib/listSearch';
import { useLookups } from '../../lib/lookups';
import { useSettings } from '../../lib/settings';
import type { BureauRef, ProjectRow } from '../../lib/types';
import { useDocument, useShortcut, keys } from '../../shell/docs';
import { Ribbon, RibbonButton, RibbonColumn, RibbonGroup, RibbonSmall } from '../../shell/ribbon';
import { StatusText } from '../../shell/StatusText';
import { Button, Chip, SelectField } from '../../ui/controls';
import { useGrid, type Column } from '../../ui/DataTable';
import { useGridExport } from '../../ui/gridExport';
import { Highlight } from '../../ui/Highlight';
import { Icon, type IconName } from '../../ui/Icon';
import { NavItem, Pane, PaneTitle } from '../../ui/layout';
import { describeFilters, ExportRibbonGroup, ListFrame, ListSearchBox, useListRows, useListSelection, type ListChip } from '../../ui/ListFrame';
import { LookupPicker } from '../../ui/LookupPicker';
import { Menu, useMenu, useToast, type MenuItem } from '../../ui/popups';
import { BureauSearch } from '../../ui/SearchBoxes';
import { useBureauDialog } from '../bureaus/BureauDialog';
import { FileManagerDialog } from '../documents/FileManager';
import { QrSvg } from '../engineers/PersonalQr';
import { useReportViewer } from '../reports/ReportViewer';
import { useSettingsDialog } from '../SettingsDialog';
import { BureauName, Code, PayChip, PayDot, payState, WORK_ICON } from './common';
import { Duplicates } from './Duplicates';
import { useProjectRefresh } from './form';
import { DeleteProject, usePayWork, useProjectDialog, type ProjectSection } from './ProjectDialog';
import { ProjectQrDialog, useProjectQr } from './ProjectQr';
import { isProjectAddress, useProjectScan } from './projectScan';
import { useProjectText } from './projectText';
import { CalculatorDialog } from './Taxes';
import { useTaxText } from './taxText';

type View = 'all' | 'attention' | 'unpaid' | 'partly_paid' | 'paid' | 'none';
type Filters = { type: string; status: string; year: string; bureau: BureauRef | null };
const NO_FILTERS: Filters = { type: '', status: '', year: '', bureau: null };
const THIS_YEAR = new Date().getFullYear();

export function ProjectsPage() {
  const p = useProjectText();
  const pay = usePayWork();
  const { t, number, lang } = useI18n();
  const { can } = useAuth();
  const lookups = useLookups();
  const openProject = useProjectDialog();
  const openBureau = useBureauDialog();
  const { pageSize: PER_PAGE } = useSettings();
  const toast = useToast();
  const refresh = useProjectRefresh();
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
  const [sort, setSort] = useState('-code_no');
  const [page, setPage] = useState(1);
  const [showFilters, setShowFilters] = useState(true);
  const [showPreview, setShowPreview] = useState(true);
  const [deleting, setDeleting] = useState<ProjectRow | null>(null);
  const [docsFor, setDocsFor] = useState<ProjectRow | null>(null);
  const [qrFor, setQrFor] = useState<ProjectRow | null>(null);
  const [duplicates, setDuplicates] = useState(false);

  // A USB scanner types the address of a project's QR code into the search box: it opens the project.
  const scan = useProjectScan(useCallback(({ id, code }) => { search.setQ(code); openProject(id); }, [search.setQ, openProject]), true); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (isProjectAddress(search.q)) void scan(search.q); }, [search.q, scan]);

  useEffect(() => setPage(1), [debouncedQ, view, kind, filters, sort]);

  const query: Query = useMemo(() => ({
    q: debouncedQ,
    sort,
    tax: view === 'all' || view === 'attention' ? undefined : view,
    attention: view === 'attention' ? 1 : undefined,
    tax_kind: kind || undefined,
    year: filters.year || undefined,
    'filter[type_id]': filters.type || undefined,
    'filter[status_id]': filters.status || undefined,
    bureau_id: filters.bureau?.id,
  }), [debouncedQ, sort, view, kind, filters]);

  const attention = useQuery({ queryKey: ['projects', 'attention'], queryFn: () => api.get<Page<ProjectRow>>('/projects', { attention: 1, per_page: 1 }).then((r) => r.meta.total) }).data ?? 0;

  const ofKind = (row: ProjectRow, k: TaxKind) => row.works.filter((x) => x.tax_kind === k);
  /** Two works of one kind only after joining old records: the amounts are of the same tax. */
  const iqd = (row: ProjectRow, k: TaxKind, key: 'tax' | 'paid' | 'remaining') => ofKind(row, k).reduce((sum, x) => sum + (x.currency === 'IQD' ? Number(x[key] ?? 0) : 0), 0);
  const attentionText = (r: ProjectRow) => r.attention.map((a) => p(a === 'tax_due' ? 'attTax' : a === 'no_staff' ? 'attNoStaff' : 'attExpired')).join('\n');
  const allColumns: Column<ProjectRow>[] = [
    { key: 'code', label: p('code'), width: '14%', sort: 'code_no', groupable: false, text: (r) => r.code, render: (r) => <Code c={r.code} /> },
    { key: 'name', label: t('project'), width: '18%', sort: 'name', text: (r) => r.name, render: (r) => (
      <span className="p-clip"><Highlight text={r.name} q={search.text} />{r.attention.length > 0 && <span className="c-amber" style={{ marginInlineStart: 6 }} title={attentionText(r)}><Icon name="alert" size={13} /></span>}</span>
    ) },
    { key: 'owner', label: p('owner'), width: '15%', sort: 'owner_name', text: (r) => r.owner_name, render: (r) => <span className="p-clip"><Highlight text={r.owner_name} q={search.text} /></span> },
    { key: 'area', label: t('sizeM2'), width: '11%', sort: 'size_m2', ltr: true, groupable: false, text: (r) => (r.size_m2 ? Number(r.size_m2) : null), render: (r) => (r.size_m2 ? number(Number(r.size_m2)) : '—') },
    ...TAX_KINDS.map((k): Column<ProjectRow> => ({
      key: k, label: p(k), width: '14%', text: (r) => ofKind(r, k).map((x) => `${x.bureau.keu_id} · ${x.bureau.name}`).join(' / '),
      render: (r) => {
        const works = ofKind(r, k);
        if (works.length === 0) return <span className="muted">—</span>;
        return <span className="p-cell" title={works.map((x) => `${x.bureau.keu_id} · ${x.bureau.name}`).join('\n')}>{works.map((x) => <PayDot key={x.id} w={x} />)}<span className="ltr">{works[0].bureau.keu_id}</span><span className="muted p-clip">{works[0].bureau.name}</span></span>;
      },
    })),
    { key: 'type', label: t('type'), width: '11%', hidden: true, text: (r) => lookups.label('project-types', r.type_id), render: (r) => lookups.label('project-types', r.type_id) },
    { key: 'status', label: t('status'), width: '10%', hidden: true, text: (r) => lookups.label('project-statuses', r.status_id), render: (r) => lookups.label('project-statuses', r.status_id) },
    { key: 'location', label: t('location'), width: '14%', hidden: true, text: (r) => r.location ?? '', render: (r) => r.location ?? '' },
    { key: 'phone', label: p('phone'), width: '12%', hidden: true, ltr: true, groupable: false, text: (r) => r.owner_phone ?? '', render: (r) => r.owner_phone ?? '' },
    { key: 'added', label: w('added'), width: '11%', ltr: true, hidden: true, text: (r) => r.created_at.slice(0, 10), render: (r) => r.created_at.slice(0, 10) },
    { key: 'start', label: t('startDate'), width: '11%', hidden: true, sort: 'start_date', ltr: true, text: (r) => r.start_date ?? '', render: (r) => r.start_date },
    { key: 'startYear', label: t('startYear'), width: '8%', ltr: true, hidden: true, text: (r) => r.start_date?.slice(0, 4) ?? '', render: (r) => r.start_date?.slice(0, 4) ?? '' },
    { key: 'end', label: t('endDate'), width: '11%', ltr: true, hidden: true, text: (r) => r.end_date ?? '', render: (r) => r.end_date ?? '' },
    { key: 'staff', label: p('engineers'), width: '8%', ltr: true, hidden: true, text: (r) => r.staff_count, sum: (r) => r.staff_count, render: (r) => number(r.staff_count) },
    ...TAX_KINDS.flatMap((k) => (['tax', 'paid', 'remaining'] as const).map((key): Column<ProjectRow> => ({
      key: `${k}_${key}`, label: `${w(k)}: ${w(key === 'tax' ? 'due' : key === 'paid' ? 'paid' : 'left')} IQD`, width: '14%', ltr: true, hidden: true, groupable: false,
      text: (r) => iqd(r, k, key) || null, sum: (r) => iqd(r, k, key), render: (r) => (iqd(r, k, key) ? number(iqd(r, k, key)) : ''),
    }))),
  ];
  const grid = useGrid('projects2', allColumns);
  const { list, rows, total, lastPage, loadAll } = useListRows({ queryKey: 'projects', path: '/projects', query, page, perPage: PER_PAGE, grid });
  const { selected, setSelected, chosen } = useListSelection(rows, (r) => r.id, null);
  const exporter = useGridExport<ProjectRow>();

  const openRow = (r: ProjectRow, section?: ProjectSection) => openProject(r.id, section);
  const openReport = (r: ProjectRow) => report('project-profile', { project: String(r.id), project__label: `${r.code} · ${r.name}` });
  const copy = (text: string) => { void copyText(text).then(() => toast(t('copied'))); };

  const rowMenu = (r: ProjectRow, x: number, y: number) => {
    const bureaus = [...new Map(r.works.map((k) => [k.bureau.id, k.bureau])).values()];
    const due = r.works.filter((k) => payState(k) !== 'paid');
    menu.open({
      x, y, head: `${r.code} · ${r.name}`,
      items: [
        { label: can('supervision.edit') ? t('openEdit') : t('open'), icon: 'edit', shortcut: 'Enter', onSelect: () => openRow(r) },
        { label: p('qr'), icon: 'qr', tone: 'violet', onSelect: () => setQrFor(r) },
        { label: p('projectReport'), icon: 'doc', disabled: !can('reports.view'), onSelect: () => openReport(r) },
        { separator: true },
        { label: t('projectStaff'), icon: 'users', onSelect: () => openRow(r, 'staff') },
        { label: t('payments'), icon: 'money', disabled: !can('payments.bureaus.view'), onSelect: () => openRow(r, 'payments') },
        { label: t('documents'), icon: 'folder', disabled: !can('documents.projects.view'), onSelect: () => setDocsFor(r) },
        ...(due.length > 0 ? [{ separator: true } as MenuItem] : []),
        ...due.map((k): MenuItem => ({ label: `${t('payNew')}: ${p(k.tax_kind)}`, icon: 'money', tone: 'green', disabled: !can('payments.bureaus.create'), onSelect: () => pay(r.id, k) })),
        ...(bureaus.length > 0 ? [{ separator: true } as MenuItem] : []),
        ...bureaus.map((b): MenuItem => ({ label: `${t('bureau')} ${b.keu_id} · ${b.name}`, icon: 'building', onSelect: () => openBureau(b.id) })),
        { separator: true },
        { label: p('copyCode'), icon: 'copy', tone: 'gray', onSelect: () => copy(r.code) },
        { label: t('copyName'), icon: 'copy', tone: 'gray', onSelect: () => copy(r.name) },
        { separator: true },
        { label: t('delete'), icon: 'trash', danger: true, shortcut: 'Del', disabled: !can('supervision.edit'), onSelect: () => setDeleting(r) },
      ],
    });
  };

  useShortcut(keys.ctrl('n'), () => openProject('new'), can('supervision.edit'));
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
      await refresh();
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
  const viewLabel: Record<View, string> = { all: t('all'), attention: p('attention'), unpaid: p('unpaid'), partly_paid: p('partly'), paid: p('allPaid'), none: t('noTax') };
  const show = (key: View, icon: IconName) => <NavItem icon={icon} label={viewLabel[key]} active={view === key} onClick={() => setView(key)} count={key === 'attention' && attention > 0 ? <Chip tone="warn">{number(attention)}</Chip> : undefined} />;
  /** Every project of the list as filtered now, for Excel and PDF. */
  const source = () => ({
    title: [t('supervisionProjects'), kind && p(kind), viewLabel[view]].filter(Boolean).join(' · '),
    fileName: lang === 'en' ? 'projects' : 'پرۆژەکان',
    subtitle: describeFilters(t('search'), search.text, chips),
    grid, total, rows: loadAll,
  });
  const years = Array.from({ length: 10 }, (_, i) => THIS_YEAR - i);

  return (
    <>
      <Ribbon>
        <RibbonGroup label={t('record')}>
          <RibbonButton changes icon="plus" tone="green" label={t('newProject')} onClick={() => openProject('new')} disabled={!can('supervision.edit')} shortcut="Ctrl+N" />
          <RibbonButton icon="edit" label={t('rbEdit')} onClick={() => chosen && openRow(chosen)} disabled={!chosen} shortcut="Enter" />
          <RibbonButton icon="trash" tone="red" label={t('rbDelete')} onClick={() => chosen && setDeleting(chosen)} disabled={!chosen || !can('supervision.edit')} shortcut="Del" />
        </RibbonGroup>
        <RibbonGroup label={t('selectedProject')}>
          <RibbonButton icon="qr" tone="violet" label={p('qr')} onClick={() => chosen && setQrFor(chosen)} disabled={!chosen} />
          <RibbonButton icon="doc" label={p('report')} onClick={() => chosen && openReport(chosen)} disabled={!chosen || !can('reports.view')} />
          <RibbonColumn>
            <RibbonSmall icon="users" label={p('engineers')} onClick={() => chosen && openRow(chosen, 'staff')} disabled={!chosen} />
            <RibbonSmall icon="money" label={t('rbPayments')} onClick={() => chosen && openRow(chosen, 'payments')} disabled={!chosen || !can('payments.bureaus.view')} />
            <RibbonSmall icon="folder" label={t('rbDocs')} onClick={() => chosen && setDocsFor(chosen)} disabled={!chosen || !can('documents.projects.view')} />
          </RibbonColumn>
        </RibbonGroup>
        <RibbonGroup label={w('taxes')}>
          <RibbonButton icon="chart" tone="green" label={w('rbCalculator')} onClick={() => setCalculator(true)} />
          {can('taxes.rates') && <RibbonButton icon="money" tone="green" label={w('rbRates')} onClick={() => openSettings('tax-rates')} />}
        </RibbonGroup>
        <RibbonGroup label={t('data')}>
          <RibbonButton icon="link" tone="violet" label={p('duplicates')} onClick={() => setDuplicates(true)} disabled={!can('supervision.edit')} />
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
      <StatusText>{number(total)} {t('projectsWord')}{chosen ? ` · ${t('selected')}: ${chosen.code} · ${chosen.name}` : ''}</StatusText>

      {showFilters && (
        <Pane width={236}>
          <PaneTitle>{p('show')}</PaneTitle>
          <div style={{ padding: '0 6px' }} className="col">
            {show('all', 'list')}
            {show('attention', 'alert')}
            {show('unpaid', 'x')}
            {show('partly_paid', 'clock')}
            {show('paid', 'check')}
          </div>
          <PaneTitle>{p('byWork')}</PaneTitle>
          <div style={{ padding: '0 6px' }} className="col">
            <NavItem icon="list" label={w('all')} active={kind === ''} onClick={() => setKind('')} />
            {TAX_KINDS.map((k) => <NavItem key={k} icon={WORK_ICON[k]} label={p(k)} active={kind === k} onClick={() => setKind(k)} />)}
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
        search={<ListSearchBox search={search} placeholder={p('search')} width={320} onEnter={() => void scan(search.q)} />}
        tools={<span className="p-legend"><span className="p-dot ok" />{p('paid')}<span className="p-dot part" />{p('part')}<span className="p-dot no" />{p('notPaid')}</span>}
        chips={chips}
        fetching={list.isFetching}
        total={total}
        exporter={exporter}
        source={source}
        grid={grid}
        pager={{ page, lastPage, perPage: PER_PAGE, onPage: setPage }}
        table={{
          label: t('supervisionProjects'), rows, rowKey: (r) => r.id, selected, onSelect: (r) => setSelected(r.id), onOpen: (r) => openRow(r),
          onContextMenu: rowMenu, sort, onSort: setSort, loading: list.isLoading, empty: t('noResults'),
        }}
      />

      {showPreview && (
        <Pane width={286} side="end">
          {chosen ? <Preview row={chosen} onOpen={() => openRow(chosen)} onQr={() => setQrFor(chosen)} onReport={can('reports.view') ? () => openReport(chosen) : undefined} onBureau={openBureau} /> : <div className="empty">{t('selectARow')}</div>}
        </Pane>
      )}

      {calculator && <CalculatorDialog onClose={() => setCalculator(false)} onNew={can('supervision.edit') ? (k, area) => { setCalculator(false); openProject('new', undefined, { kind: k, area }); } : undefined} />}
      <Menu state={menu.state} onClose={menu.close} />
      {docsFor && <FileManagerDialog owner={{ owner: 'project', id: docsFor.id, name: `${docsFor.code} · ${docsFor.name}`, no: docsFor.id }} onClose={() => setDocsFor(null)} />}
      {qrFor && <ProjectQrDialog project={qrFor} onClose={() => setQrFor(null)} />}
      {duplicates && <Duplicates onClose={() => setDuplicates(false)} />}
      {deleting && <DeleteProject project={deleting} onDelete={() => void remove()} onClose={() => setDeleting(null)} />}
    </>
  );
}

function Preview({ row, onOpen, onQr, onReport, onBureau }: { row: ProjectRow; onOpen: () => void; onQr: () => void; onReport?: () => void; onBureau: (id: number) => void }) {
  const { t, number } = useI18n();
  const p = useProjectText();
  const lookups = useLookups();
  const qr = useProjectQr(row.id).data;
  return (
    <div className="p-prev">
      <Code c={row.code} big />
      <b>{row.name}</b>
      {row.status_id && <Chip tone={row.status_id === 1 ? 'ok' : 'mute'}>{lookups.label('project-statuses', row.status_id)}</Chip>}
      <button type="button" className="pq-tile" title={p('printCheck')} aria-label={p('qr')} onClick={onQr}>
        {qr ? <QrSvg text={qr.verify_url} size={84} /> : <span className="pq-svg pq-wait" style={{ width: 84, height: 84 }}><Icon name="qr" size={26} /></span>}
      </button>
      <dl className="p-facts">
        <dt>{p('owner')}</dt><dd>{row.owner_name}</dd>
        <dt>{t('phone')}</dt><dd className="ltr">{row.owner_phone ?? '—'}</dd>
        <dt>{t('location')}</dt><dd>{row.location ?? '—'}</dd>
        <dt>{t('type')}</dt><dd>{lookups.label('project-types', row.type_id) || '—'}</dd>
        <dt>{t('sizeM2')}</dt><dd>{row.size_m2 ? <><span className="ltr">{number(Number(row.size_m2))}</span> {p('sqm')}</> : '—'}</dd>
        <dt>{p('engineers')}</dt><dd>{number(row.staff_count)}</dd>
      </dl>
      <div className="p-pw">
        {row.works.length === 0 ? <div className="muted">{p('noWorks')}</div> : row.works.map((k) => (
          <div key={k.id}>
            <span className="row"><b className="grow">{p(k.tax_kind)}</b><PayChip w={k} /></span>
            <button type="button" className="linkish" onClick={() => onBureau(k.bureau.id)}><BureauName b={k.bureau} /></button>
          </div>
        ))}
      </div>
      <div className="row" style={{ gap: 8 }}>
        <Button variant="primary" icon="edit" className="grow" onClick={onOpen}>{p('open')}</Button>
        {onReport && <Button icon="doc" onClick={onReport}>{p('report')}</Button>}
      </div>
    </div>
  );
}
