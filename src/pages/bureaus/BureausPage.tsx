import { useLetterDialog } from '../letters/LetterDialog';
import { useListFilter } from '../../lib/listFilter';
import { useConnection } from '../../lib/connection';
import { copyText } from '../../lib/clipboard';
import { useReportViewer } from '../reports/ReportViewer';
import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { ApiError, api, type Query, type Single } from '../../lib/api';
import { useAuth } from '../../lib/auth';
import { useI18n } from '../../lib/i18n';
import { usePayments } from '../payments/PaymentDialog';
import { useLookups } from '../../lib/lookups';
import { useSettings } from '../../lib/settings';
import type { BureauRow, SubscriptionBrief, SubscriptionStatus } from '../../lib/types';
import { useDocs, useDocument, useShortcut, keys } from '../../shell/docs';
import { useRcText } from '../renewals/text';
import { Ribbon, RibbonButton, RibbonColumn, RibbonGroup, RibbonSmall } from '../../shell/ribbon';
import { StatusText } from '../../shell/StatusText';
import { Button, Chip, SelectField } from '../../ui/controls';
import { LookupPicker } from '../../ui/LookupPicker';
import { useGrid, type Column } from '../../ui/DataTable';
import { describeFilters, ExportRibbonGroup, ListFrame, ListSearchBox, useListRows, useListSelection, type ListChip, type ScopeDef } from '../../ui/ListFrame';
import { useListSearch } from '../../lib/listSearch';
import { useGridExport } from '../../ui/gridExport';
import { Highlight } from '../../ui/Highlight';
import { Icon } from '../../ui/Icon';
import { NavItem, Pane, PaneTitle } from '../../ui/layout';
import { Menu, useMenu, useToast, MessageBox } from '../../ui/popups';
import { useMembersManager } from './MembersManager';
import { StatusChip, useBureauStatus } from './status/BureauStatus';
import { useStatusKinds } from './status/data';
import { useBureauDialog, type BureauSection } from './BureauDialog';
import { RenewDialog } from './RenewDialog';
import { PriceTableDialog } from './PriceTableDialog';
import { FileManagerDialog } from '../documents/FileManager';

type View = 'active' | 'all' | 'unpaid' | 'unlinked' | 'nohead';
type Filters = { type: string; status: string; branch: string; field: string; subscription: string };
const NO_FILTERS: Filters = { type: '', status: '', branch: '', field: '', subscription: '' };
const THIS_YEAR = new Date().getFullYear();

export function SubscriptionChip({ sub, year, renewal, hold }: { sub: SubscriptionBrief | null; year?: number; renewal?: SubscriptionStatus | null; /** On hold that year: no fee. */ hold?: boolean }) {
  const { t, number, lang } = useI18n();
  if (hold) return <Chip tone="info" title={lang === 'ku' ? 'ئەو ساڵە کرێی ساڵانەی لێ وەرناگیرێت' : 'No yearly fee for that year'}>{lang === 'ku' ? 'هەڵپەسێردراو' : 'On hold'}</Chip>;
  // No year opened: not renewed when the bureau's status must renew (as in the old app).
  if (!sub && renewal === 'unpaid') return <Chip tone="bad" title={t('noSubscriptionYear')}>{t('subUnpaid')}</Chip>;
  if (!sub) return <Chip tone="mute" title={year ? `${year}` : undefined}>{t('subNone')}</Chip>;
  if (sub.status === 'paid') return <Chip tone="ok">{t('subPaid')}</Chip>;
  if (sub.status === 'partly_paid') return <Chip tone="warn" title={`${t('remaining')}: ${number(Number(sub.remaining))} ${sub.currency}`}>{t('subPartly')}</Chip>;
  return <Chip tone="bad">{t('subUnpaid')}</Chip>;
}

type BureauScope = 'all' | 'keu' | 'name' | 'owner' | 'phone' | 'member';
const SCOPES: BureauScope[] = ['all', 'keu', 'name', 'owner', 'phone', 'member'];
type Counts = { all: number; active: number; not_renewed: number; owner_not_linked: number; missing_head: number };

export function BureausPage() {
  const docs = useDocs();
  const rc = useRcText();
  const payments = usePayments();
  const openMembers = useMembersManager();
  const { t, number, lang } = useI18n();
  const { can } = useAuth();
  const lookups = useLookups();
  const openBureau = useBureauDialog();
  const changeStatus = useBureauStatus();
  const kinds = useStatusKinds();
  const active = kinds.idOf('active');
  const sw = (ku: string, en: string) => (lang === 'ku' ? ku : en);
  const { pageSize: PER_PAGE } = useSettings();
  const toast = useToast();
  const queryClient = useQueryClient();
  const menu = useMenu();
  const openLetter = useLetterDialog();
  const report = useReportViewer();
  const exporter = useGridExport<BureauRow>();
  useDocument(t('bureaus'), 'building');

  const search = useListSearch<BureauScope>({ storageKey: 'keu.bureauSearchScope', scopes: SCOPES, number: 'keu', phone: 'phone' });
  const scopes: Record<BureauScope, ScopeDef> = {
    all: { label: t('searchInAll'), placeholder: t('bSearchPhAll'), icon: 'search' },
    keu: { label: t('searchInKeu'), placeholder: t('bSearchPhKeu'), icon: 'idcard' },
    name: { label: t('searchInName'), placeholder: t('bSearchPhName'), icon: 'building' },
    owner: { label: t('bSearchInOwner'), placeholder: t('bSearchPhOwner'), icon: 'user' },
    phone: { label: t('searchInPhone'), placeholder: t('searchPhPhone'), icon: 'phone' },
    member: { label: t('bSearchInMember'), placeholder: t('bSearchPhMember'), icon: 'users' },
  };
  const [view, setView] = useState<View>('active');
  const [year, setYear] = useState(THIS_YEAR);
  const [filters, setFilters] = useState<Filters>(NO_FILTERS);
  // From the dashboard: a chart bar opens the list filtered.
  useListFilter('bureaus', (f) => { search.setQ(''); setView('all'); setFilters({ ...NO_FILTERS, ...f }); setShowFilters(true); });
  const [sort, setSort] = useState('-keu_id');
  const [page, setPage] = useState(1);
  const [docsFor, setDocsFor] = useState<BureauRow | null>(null);
  const [showFilters, setShowFilters] = useState(true);
  const [showPreview, setShowPreview] = useState(true);
  const [deleting, setDeleting] = useState<BureauRow | null>(null);
  const [renewing, setRenewing] = useState(false);
  const [pricing, setPricing] = useState(false);

  useEffect(() => setPage(1), [search.text, search.scope, view, filters, sort, year]);

  const query: Query = useMemo(() => {
    return {
      ...search.params,
      sort,
      year,
      'filter[status_id]': view === 'active' ? active : filters.status || undefined,
      'filter[type_id]': filters.type || undefined,
      'filter[branch_id]': filters.branch || undefined,
      field_id: filters.field || undefined,
      subscription: view === 'unpaid' ? 'unpaid' : filters.subscription || undefined,
      owner_linked: view === 'unlinked' ? 0 : undefined,
      missing_head: view === 'nohead' ? 1 : undefined,
    };
  }, [search.text, search.scope, sort, view, filters, year, active]); // eslint-disable-line react-hooks/exhaustive-deps

  const counts = useQuery({
    queryKey: ['bureaus', 'counts', year],
    queryFn: () => api.get<Single<Counts>>('/bureaus/counts', { year }).then((r) => r.data),
    staleTime: 30_000,
  });

  const exact = search.exact;
  const hl = search.hl;
  const owner = (b: BureauRow): ReactNode => b.owner
    ? <Highlight text={b.owner.full_name} q={hl(['all', 'owner'])} />
    : (
      <span className="row" style={{ gap: 6 }} title={t('ownerNotLinked')}>
        <span className="muted"><Highlight text={b.owner_name || '—'} q={hl(['all', 'owner'])} /></span>
        <Icon name="link" size={14} className="c-amber" />
      </span>
    );
  const fieldText = (b: BureauRow) => b.fields.map((f) => lookups.label('fields', f)).join('، ');
  const fieldNames = (b: BureauRow): ReactNode => {
    const missing = b.fields_without_head ?? [];
    const text = fieldText(b);
    return missing.length === 0 ? text : (
      <span className="row" style={{ gap: 6 }} title={`${t('fieldsNoHead')}: ${missing.map((f) => lookups.label('fields', f)).join('، ')}`}>
        <span style={{ overflow: 'hidden', textOverflow: 'ellipsis' }}>{text}</span>
        <Icon name="crown" size={14} className="c-amber" />
      </span>
    );
  };
  const subText = (b: BureauRow) => {
    if (b.on_hold) return sw('هەڵپەسێردراو', 'On hold');
    const s = b.subscription?.status ?? (b.renewal === 'unpaid' ? 'unpaid' : 'none');
    return t(SUB_LABEL[s] ?? 'subNone');
  };
  const money = (v: string | undefined) => (v === undefined ? '' : number(Number(v)));

  const allColumns: Column<BureauRow>[] = [
    { key: 'keu', label: t('bureauNo'), width: '8%', sort: 'keu_id', bold: true, text: (b) => b.keu_id, render: (b) => b.keu_id },
    { key: 'name', label: t('bureauName'), width: '20%', sort: 'name', text: (b) => b.name, render: (b) => <span className="row"><span className="bureau-ico"><Icon name="building" size={14} /></span><span><Highlight text={b.name} q={hl(['all', 'name'])} />{b === exactRow && <span className="exact-tag">{t('bExactNo')}</span>}</span></span> },
    { key: 'owner', label: t('owner'), width: '20%', text: (b) => b.owner?.full_name ?? b.owner_name ?? '', render: owner },
    { key: 'fields', label: t('fields'), width: '18%', groupable: true, text: fieldText, render: fieldNames },
    { key: 'type', label: t('type'), width: '10%', groupable: true, text: (b) => lookups.label('bureau-types', b.type_id), render: (b) => lookups.label('bureau-types', b.type_id) },
    { key: 'status', label: t('status'), width: '9%', groupable: true, hidden: true, text: (b) => lookups.label('bureau-statuses', b.status_id), render: (b) => lookups.label('bureau-statuses', b.status_id) },
    { key: 'branch', label: t('branch'), width: '9%', groupable: true, hidden: true, text: (b) => lookups.label('branches', b.branch_id), render: (b) => lookups.label('branches', b.branch_id) },
    { key: 'phone', label: t('phone'), width: '11%', ltr: true, hidden: true, text: (b) => b.phone ?? '', render: (b) => <Highlight text={b.phone} q={hl(['all', 'phone'])} /> },
    { key: 'members', label: t('members'), width: '7%', ltr: true, hidden: true, groupable: true, text: (b) => b.members_count ?? 0, sum: (b) => b.members_count ?? 0, render: (b) => number(b.members_count ?? 0) },
    { key: 'fieldCount', label: t('fieldCount'), width: '6%', ltr: true, hidden: true, groupable: true, text: (b) => b.fields.length, render: (b) => number(b.fields.length) },
    { key: 'head', label: t('noHeadShort'), width: '10%', hidden: true, groupable: true, text: (b) => (b.fields_without_head ?? []).map((f) => lookups.label('fields', f)).join('، '), render: (b) => <span className="c-amber">{(b.fields_without_head ?? []).map((f) => lookups.label('fields', f)).join('، ')}</span> },
    { key: 'sub', label: `${t('subscription')} ${year}`, name: `${t('subscription')} ${year}`, width: '12%', groupable: true, text: subText, render: (b) => <SubscriptionChip sub={b.subscription} year={year} renewal={b.renewal} hold={b.on_hold} /> },
    { key: 'due', label: t('amountDue'), width: '10%', ltr: true, hidden: true, text: (b) => (b.subscription ? Number(b.subscription.amount_due) : null), sum: (b) => Number(b.subscription?.amount_due ?? 0), render: (b) => money(b.subscription?.amount_due) },
    { key: 'paid', label: t('paidAmount'), width: '10%', ltr: true, hidden: true, text: (b) => (b.subscription ? Number(b.subscription.paid) : null), sum: (b) => Number(b.subscription?.paid ?? 0), render: (b) => <span className="c-green">{money(b.subscription?.paid)}</span> },
    { key: 'remaining', label: t('remaining'), width: '10%', ltr: true, hidden: true, text: (b) => (b.subscription ? Number(b.subscription.remaining) : null), sum: (b) => Number(b.subscription?.remaining ?? 0), render: (b) => <b>{money(b.subscription?.remaining)}</b> },
    { key: 'created', label: t('createdOn'), width: '10%', ltr: true, hidden: true, sort: 'created_at', text: (b) => b.created_at?.slice(0, 10) ?? '', render: (b) => b.created_at?.slice(0, 10) ?? '' },
  ];
  const grid = useGrid('bureaus', allColumns);

  const { list, rows, total, lastPage, loadAll } = useListRows({ queryKey: 'bureaus', path: '/bureaus', query, page, perPage: PER_PAGE, grid });
  const exactRow = exact !== null && page === 1 && rows[0]?.keu_id === exact ? rows[0] : null;
  const { selected, setSelected, chosen } = useListSelection(rows, (b) => b.id, exactRow);

  const openRow = (b: BureauRow, section?: BureauSection) => openBureau(b.id, section);

  const rowMenu = (b: BureauRow, x: number, y: number) => menu.open({
    x, y, head: `${b.keu_id} · ${b.name}`,
    items: [
      { label: can('bureaus.edit') ? t('openEdit') : t('open'), icon: 'edit', shortcut: 'Enter', onSelect: () => openRow(b) },
      { label: t('rbMembers'), icon: 'users', onSelect: () => openMembers(b.id) },
      { label: t('rbSubs'), icon: 'calendar', onSelect: () => openRow(b, 'subscriptions') },
      { label: t('rbProjects'), icon: 'project', onSelect: () => openRow(b, 'projects') },
      { label: sw('گۆڕینی دۆخ', 'Status'), icon: 'pause', disabled: !can('bureaus.edit') || kinds.kindOf(b.status_id) === 'closed', onSelect: () => changeStatus(b.id) },
      { label: sw('کەشفی حساب', 'Statement'), icon: 'print', disabled: !can('reports.view'), onSelect: () => report('bureau-statement', { bureau: String(b.id), bureau__label: b.name, bureau__no: String(b.keu_id) }) },
      { label: t('documents'), icon: 'folder', disabled: !can('documents.bureaus.view'), onSelect: () => setDocsFor(b) },
      { label: t('letter'), icon: 'letter', disabled: !can('letters.create'), onSelect: () => openLetter({ new: true, bureau: { id: b.id, keu_id: b.keu_id, name: b.name } }) },
      { label: t('rbReport'), icon: 'print', disabled: !can('reports.view'), onSelect: () => report('bureau-profile', { bureau: String(b.id), bureau__label: b.name, bureau__no: String(b.keu_id) }) },
      { separator: true },
      { label: t('newPaymentFor'), icon: 'money', tone: 'green', onSelect: () => payments.newPayment({ bureau: { id: b.id, keu_id: b.keu_id, name: b.name } }), disabled: !can('payments.bureaus.create') },
      { separator: true },
      { label: t('copyBureauNo'), icon: 'copy', tone: 'gray', onSelect: () => { void copyText(String(b.keu_id)); toast(t('copied')); } },
      { label: t('copyName'), icon: 'copy', tone: 'gray', onSelect: () => { void copyText(b.name); toast(t('copied')); } },
      { separator: true },
      { label: t('delete'), icon: 'trash', danger: true, shortcut: 'Del', disabled: !can('bureaus.delete'), onSelect: () => setDeleting(b) },
    ],
  });

  const remove = async () => {
    if (!deleting) return;
    try {
      await api.delete(`/bureaus/${deleting.id}`);
      toast(t('deleted'));
      setDeleting(null);
      await queryClient.invalidateQueries({ queryKey: ['bureaus'] });
    } catch (e) {
      toast(e instanceof ApiError ? e.message : t('error'), 'bad');
    }
  };

  const viewLabel: Record<View, string> = {
    active: t('activeBureaus'), all: t('allBureaus'), unpaid: `${t('unpaidIn')} ${year}`, unlinked: t('ownerNotLinkedView'), nohead: t('missingHeadView'),
  };
  const filterCount = Object.values(filters).filter(Boolean).length;
  const chips: ListChip[] = ([
    filters.type && ['type', `${t('type')}: ${lookups.label('bureau-types', Number(filters.type))}`],
    filters.status && view !== 'active' && ['status', `${t('status')}: ${lookups.label('bureau-statuses', Number(filters.status))}`],
    filters.branch && ['branch', `${t('branch')}: ${lookups.label('branches', Number(filters.branch))}`],
    filters.field && ['field', `${t('field')}: ${lookups.label('fields', Number(filters.field))}`],
    filters.subscription && view !== 'unpaid' && ['subscription', `${t('subscription')} ${year}: ${t(SUB_LABEL[filters.subscription])}`],
  ].filter(Boolean) as [keyof Filters, string][]).map(([key, text]) => ({ key, text, onClear: () => setFilters({ ...filters, [key]: '' }) }));

  /** Every row of the list as filtered now, for Excel and PDF. */
  const source = () => ({
    title: `${t('bureaus')} · ${viewLabel[view]}`,
    fileName: lang === 'en' ? 'bureaus' : 'نووسینگەکان',
    subtitle: describeFilters(t('search'), search.text, chips),
    grid, total, rows: loadAll,
  });

  useShortcut(keys.ctrl('n'), () => openBureau('new'), can('bureaus.create'));
  useShortcut(keys.plain('F5'), () => { void list.refetch(); void counts.refetch(); });
  useShortcut(keys.plain('F2'), () => chosen && openRow(chosen), !!chosen);
  useShortcut(keys.ctrl('f'), search.focus);
  useShortcut(keys.ctrl('p'), () => exporter.print(source()));
  useShortcut(keys.plain('Delete'), () => chosen && setDeleting(chosen), can('bureaus.delete') && !!chosen);

  const years = Array.from({ length: 6 }, (_, i) => THIS_YEAR + 1 - i);
  const c = counts.data;
  const count = (n: number | undefined) => (n === undefined ? undefined : number(n));

  return (
    <>
      <Ribbon>
        <RibbonGroup label={t('record')}>
          <RibbonButton changes icon="building" label={t('rbAdd')} onClick={() => openBureau('new')} disabled={!can('bureaus.create')} shortcut="Ctrl+N" />
          <RibbonButton icon="edit" label={t('rbEdit')} onClick={() => chosen && openRow(chosen)} disabled={!chosen} shortcut="Enter" />
          <RibbonButton icon="trash" tone="red" label={t('rbDelete')} onClick={() => chosen && setDeleting(chosen)} disabled={!chosen || !can('bureaus.delete')} shortcut="Del" />
        </RibbonGroup>
        <RibbonGroup label={t('selectedBureau')}>
          <RibbonButton icon="users" tone="violet" label={t('rbMembers')} onClick={() => chosen && openMembers(chosen.id)} disabled={!chosen} />
          <RibbonButton icon="money" tone="green" label={t('rbPayment')} onClick={() => chosen && payments.newPayment({ bureau: { id: chosen.id, keu_id: chosen.keu_id, name: chosen.name } })} disabled={!chosen || !can('payments.bureaus.create')} />
          <RibbonButton changes icon="pause" tone="amber" label={sw('دۆخ', 'Status')} onClick={() => chosen && changeStatus(chosen.id)} disabled={!chosen || !can('bureaus.edit') || kinds.kindOf(chosen.status_id) === 'closed'} />
          <RibbonColumn>
            <RibbonSmall icon="calendar" label={t('rbSubs')} onClick={() => chosen && openRow(chosen, 'subscriptions')} disabled={!chosen} />
            <RibbonSmall icon="project" label={t('rbProjects')} onClick={() => chosen && openRow(chosen, 'projects')} disabled={!chosen} />
            <RibbonSmall icon="folder" label={t('rbDocs')} onClick={() => chosen && setDocsFor(chosen)} disabled={!chosen || !can('documents.bureaus.view')} />
          </RibbonColumn>
        </RibbonGroup>
        <RibbonGroup label={t('yearlySubscription')}>
          <RibbonButton changes icon="calendar" tone="green" label={t('rbNewYear')} onClick={() => setRenewing(true)} disabled={!can('bureaus.edit')} />
          <RibbonButton icon="money" tone="green" label={t('rbPrices')} onClick={() => setPricing(true)} />
          <RibbonButton icon="alert" tone="red" label={t('rbUnpaid')} onClick={() => setView('unpaid')} />
          <RibbonButton icon="phone" tone="blue" label={rc('rcOpenList')} onClick={() => docs.open('/bureaus/calls')} />
        </RibbonGroup>
        <ExportRibbonGroup exporter={exporter} source={source} total={total} />
        <RibbonGroup label={t('view')}>
          <RibbonButton icon="refresh" label={t('rbRefresh')} onClick={() => { void list.refetch(); void counts.refetch(); }} shortcut="F5" />
          <RibbonColumn>
            <RibbonSmall icon="filter" tone="blue" label={t('rbFilters')} pressed={showFilters} onClick={() => setShowFilters(!showFilters)} />
            <RibbonSmall icon="eye" tone="blue" label={t('rbPreview')} pressed={showPreview} onClick={() => setShowPreview(!showPreview)} />
          </RibbonColumn>
        </RibbonGroup>
      </Ribbon>
      <StatusText>{number(total)} {t('bureaus')}{chosen ? ` · ${t('selected')}: ${chosen.keu_id}` : ''}</StatusText>

      {showFilters && (
        <Pane width={236}>
          <PaneTitle>{t('views')}</PaneTitle>
          <div style={{ padding: '0 6px' }} className="col">
            <NavItem icon="building" label={viewLabel.active} count={count(c?.active)} active={view === 'active'} onClick={() => setView('active')} />
            <NavItem icon="list" label={viewLabel.all} count={count(c?.all)} active={view === 'all'} onClick={() => setView('all')} />
            <NavItem icon="alert" label={viewLabel.unpaid} count={count(c?.not_renewed)} active={view === 'unpaid'} onClick={() => setView('unpaid')} />
            <NavItem icon="phone" label={rc('rcOpenList')} onClick={() => docs.open('/bureaus/calls')} />
            <NavItem icon="crown" label={viewLabel.nohead} count={count(c?.missing_head)} active={view === 'nohead'} onClick={() => setView('nohead')} />
            <NavItem icon="link" label={viewLabel.unlinked} count={count(c?.owner_not_linked)} active={view === 'unlinked'} onClick={() => setView('unlinked')} />
          </div>
          <PaneTitle action={filterCount > 0 && <button type="button" className="small" style={{ border: 'none', background: 'none', color: 'var(--accent)', cursor: 'pointer' }} onClick={() => setFilters(NO_FILTERS)}>{t('clear')}</button>}>
            {t('filters')}
          </PaneTitle>
          <div className="col" style={{ padding: '0 12px 12px', gap: 10 }}>
            <SelectField label={t('subscriptionYear')} value={String(year)} onValue={(v) => setYear(Number(v))} options={years.map((y) => ({ value: String(y), label: String(y) }))} />
            {view !== 'unpaid' && (
              <SelectField label={t('subscription')} value={filters.subscription} onValue={(v) => setFilters({ ...filters, subscription: v })} placeholder={t('all')}
                options={Object.entries(SUB_LABEL).map(([value, key]) => ({ value, label: t(key) }))} />
            )}
            <LookupPicker label={t('type')} type="bureau-types" value={filters.type} onValue={(v) => setFilters({ ...filters, type: v })} emptyLabel={t('all')} />
            {view !== 'active' && <LookupPicker label={t('status')} type="bureau-statuses" value={filters.status} onValue={(v) => setFilters({ ...filters, status: v })} emptyLabel={t('all')} />}
            <LookupPicker label={t('field')} type="fields" value={filters.field} onValue={(v) => setFilters({ ...filters, field: v })} emptyLabel={t('all')} filter={(e) => !e.parent_id} />
            <LookupPicker label={t('branch')} type="branches" value={filters.branch} onValue={(v) => setFilters({ ...filters, branch: v })} emptyLabel={t('all')} />
          </div>
        </Pane>
      )}

      <ListFrame
        search={<ListSearchBox search={search} scopes={scopes} tip={t('bSearchTip')} onEnter={() => { if (exactRow) openRow(exactRow); }} />}
        chips={chips}
        fetching={list.isFetching}
        total={total}
        exporter={exporter}
        source={source}
        grid={grid}
        pager={{ page, lastPage, perPage: PER_PAGE, onPage: setPage }}
        table={{
          label: t('bureaus'), rows, rowKey: (b) => b.id, selected, onSelect: (b) => setSelected(b.id), onOpen: (b) => openRow(b),
          rowClass: (b) => (b === exactRow ? 'exact' : undefined), onContextMenu: rowMenu, sort, onSort: setSort,
          loading: list.isLoading, dim: (b) => b.status_id !== active, empty: t('noResults'),
        }}
      />

      {showPreview && (
        <Pane width={300} side="end">
          {chosen ? <Preview row={chosen} year={year} onOpen={(s) => openRow(chosen, s)} /> : <div className="empty">{t('selectARow')}</div>}
        </Pane>
      )}

      <Menu state={menu.state} onClose={menu.close} />
      {docsFor && <FileManagerDialog owner={{ owner: 'bureau', id: docsFor.id, name: docsFor.name, no: docsFor.keu_id }} onClose={() => setDocsFor(null)} />}
      {pricing && <PriceTableDialog onClose={() => setPricing(false)} />}
      {renewing && <RenewDialog defaultYear={year} onClose={() => setRenewing(false)} />}
      {deleting && (
        <MessageBox kind="warning" title={t('deleteBureau')} onClose={() => setDeleting(null)}
          buttons={[{ label: t('delete'), onClick: () => void remove(), primary: true }, { label: t('cancel'), onClick: () => setDeleting(null), focus: true }]}>
          <p>{t('confirmDelete')}</p>
          <p><b>{deleting.keu_id} · {deleting.name}</b></p>
          <p className="muted small">{t('deleteBureauKeeps')}</p>
        </MessageBox>
      )}
    </>
  );
}

const SUB_LABEL: Record<string, 'subPaid' | 'subPartly' | 'subUnpaid' | 'subNone'> = {
  paid: 'subPaid', partly_paid: 'subPartly', unpaid: 'subUnpaid', none: 'subNone',
};

function Preview({ row, year, onOpen }: { row: BureauRow; year: number; onOpen: (section?: BureauSection) => void }) {
  const offline = useConnection().status !== 'ok';
  const payments = usePayments();
  const { t, number } = useI18n();
  const { can } = useAuth();
  const lookups = useLookups();
  const sub = row.subscription;
  const money = (v: string, c: string) => <span className="ltr">{number(Number(v))} {c}</span>;

  const facts: [string, ReactNode][] = [
    [t('owner'), row.owner ? <span>{row.owner.full_name} <span className="muted ltr">({row.owner.keu_id})</span></span> : <span className="c-amber">{row.owner_name || '—'} · {t('notLinked')}</span>],
    [t('type'), lookups.label('bureau-types', row.type_id)],
    [t('fields'), row.fields.map((f) => lookups.label('fields', f)).join('، ')],
    ...((row.fields_without_head ?? []).length > 0
      ? [[t('noHeadShort'), <span className="c-amber">{(row.fields_without_head ?? []).map((f) => lookups.label('fields', f)).join('، ')}</span>] as [string, ReactNode]]
      : []),
    [t('branch'), lookups.label('branches', row.branch_id)],
    [t('phone'), <span className="ltr">{row.phone}</span>],
  ];

  return (
    <>
      <div className="col" style={{ padding: '20px 18px 14px', alignItems: 'center', gap: 8, borderBottom: '1px solid var(--line-2)' }}>
        <span className="bureau-ico lg"><Icon name="building" size={34} /></span>
        <div style={{ fontSize: 16, fontWeight: 700, textAlign: 'center' }}>{row.name}</div>
        <div className="muted">{t('bureauNo')} {row.keu_id}</div>
        <StatusChip id={row.status_id} />
      </div>
      <dl style={{ margin: 0, padding: '12px 18px', display: 'grid', gridTemplateColumns: '80px minmax(0, 1fr)', gap: '9px 10px', fontSize: 12.5 }}>
        {facts.map(([k, v]) => (
          <div key={k} style={{ display: 'contents' }}>
            <dt className="muted">{k}</dt>
            <dd style={{ margin: 0, minWidth: 0 }}>{v || '—'}</dd>
          </div>
        ))}
      </dl>
      <div style={{ margin: '0 18px', padding: 12, border: '1px solid var(--line)', borderRadius: 8, display: 'flex', flexDirection: 'column', gap: 6, fontSize: 12.5 }}>
        <div className="row"><b className="grow">{t('subscription')} {year}</b><SubscriptionChip sub={sub} year={year} renewal={row.renewal} hold={row.on_hold} /></div>
        {sub ? (
          <>
            <div className="row"><span className="muted grow">{t('amountDue')}</span><span>{money(sub.amount_due, sub.currency)}</span></div>
            <div className="row"><span className="muted grow">{t('paidAmount')}</span><span className="c-green">{money(sub.paid, sub.currency)}</span></div>
            <div className="row"><span className="muted grow">{t('remaining')}</span><b>{money(sub.remaining, sub.currency)}</b></div>
          </>
        ) : (
          <span className="muted">{t('noSubscriptionYear')}</span>
        )}
      </div>
      <div style={{ padding: '14px 18px 18px', display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: 8 }}>
        <Button variant="primary" icon="edit" onClick={() => onOpen()}>{t('open')}</Button>
        {/* Not renewed or partly paid: the payment opens on that year's renewal. */}
        <Button icon="money" onClick={() => payments.newPayment({ bureau: { id: row.id, keu_id: row.keu_id, name: row.name }, ...(row.renewal && row.renewal !== 'paid' ? { renewalYear: year } : {}) })} disabled={offline || !can('payments.bureaus.create')}>{row.renewal && row.renewal !== 'paid' ? t('rbRenew') : t('payment')}</Button>
      </div>
    </>
  );
}
