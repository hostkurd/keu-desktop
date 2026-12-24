import { copyText } from '../../lib/clipboard';
import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { api, type Query, type Single } from '../../lib/api';
import { useAuth } from '../../lib/auth';
import { useI18n } from '../../lib/i18n';
import { useSettings } from '../../lib/settings';
import type { Payment, PaymentTotals } from '../../lib/types';
import { useDocument, useShortcut, keys } from '../../shell/docs';
import { Ribbon, RibbonButton, RibbonColumn, RibbonGroup, RibbonSmall } from '../../shell/ribbon';
import { StatusText } from '../../shell/StatusText';
import { Button, Chip, DateField, SelectField } from '../../ui/controls';
import { useGrid, type Column } from '../../ui/DataTable';
import { describeFilters, ExportRibbonGroup, ListFrame, ListSearchBox, useListRows, useListSelection, type ListChip } from '../../ui/ListFrame';
import { useGridExport } from '../../ui/gridExport';
import { useListSearch } from '../../lib/listSearch';
import { useLookups } from '../../lib/lookups';
import { Icon } from '../../ui/Icon';
import { LookupPicker } from '../../ui/LookupPicker';
import { NavItem, Pane, PaneTitle } from '../../ui/layout';
import { Dialog, Menu, useMenu, useToast } from '../../ui/popups';
import { useBureauDialog } from '../bureaus/BureauDialog';
import { useEngineerDialog } from '../engineers/EngineerDialog';
import { Code } from '../projects/common';
import { useProjectDialog } from '../projects/ProjectDialog';
import { usePayments } from './PaymentDialog';
import { useEditText } from './editText';
import { periodAt, shiftPeriod, timeOf, today, useMoney, usePaymentDetail, usePaymentType, type Period } from './common';

type Payer = 'all' | 'engineer' | 'bureau';
type Filters = { type: string; user: string; currency: string };
const NO_FILTERS: Filters = { type: '', user: '', currency: '' };

export function PaymentsPage() {
  const { t, number, dir, lang } = useI18n();
  const lookups = useLookups();
  const { can, user } = useAuth();
  const money = useMoney();
  const typeName = usePaymentType();
  const detail = usePaymentDetail();
  const payments = usePayments();
  const openEngineer = useEngineerDialog();
  const openBureau = useBureauDialog();
  const openProject = useProjectDialog();
  const { pageSize: PER_PAGE } = useSettings();
  const toast = useToast();
  const menu = useMenu();
  useDocument(t('payments'), 'money');

  const canEngineers = can('payments.engineers.view');
  const canBureaus = can('payments.bureaus.view');
  const canCreate = can('payments.engineers.create') || can('payments.bureaus.create');
  const canVoid = can('payments.void');
  const w = useEditText();
  /** Only yearly fee payments of engineers can be corrected; others are voided and entered again. */
  const canEdit = (p: Payment) => can('payments.engineers.edit') && !p.voided && p.payer === 'engineer' && !!p.years?.length;

  const [period, setPeriod] = useState<Period>(() => periodAt('month'));
  const [payer, setPayer] = useState<Payer>('all');
  const [voidOnly, setVoidOnly] = useState(false);
  const [filters, setFilters] = useState<Filters>(NO_FILTERS);
  const search = useListSearch({ storageKey: 'keu.paymentSearchScope' });
  const debouncedQ = search.text;
  const [sort, setSort] = useState('-created_at');
  const [page, setPage] = useState(1);
  const [showFilters, setShowFilters] = useState(true);
  const [showPreview, setShowPreview] = useState(true);
  const [range, setRange] = useState<{ from: string; to: string } | null>(null);

  useEffect(() => setPage(1), [debouncedQ, period, payer, voidOnly, filters, sort]);

  const side = payer === 'all' ? undefined : payer;
  // A search (receipt, name, KEU or bureau number) looks across every date.
  const allDates = debouncedQ !== '';
  const query: Query = useMemo(() => ({
    payer: side,
    q: debouncedQ,
    sort,
    voided: voidOnly ? true : undefined,
    'filter[paid_on][gte]': allDates ? undefined : period.from,
    'filter[paid_on][lte]': allDates ? undefined : period.to,
    'filter[type_id]': filters.type || undefined,
    'filter[created_by]': filters.user || undefined,
    'filter[currency]': filters.currency || undefined,
  }), [side, debouncedQ, allDates, sort, voidOnly, period, filters]);

  const amountIn = (c: 'IQD' | 'USD') => (p: Payment) => (p.currency === c && !p.voided ? Number(p.amount) : 0);
  const allColumns: Column<Payment>[] = [
    { key: 'receipt', label: t('payColReceipt'), width: '12%', text: (p) => p.receipt_no ?? '', render: (p) => <span className="row" style={{ gap: 6 }}><b className="ltr">{p.receipt_no ?? '—'}</b>{p.voided && <span className="c-red row" title={t('payVoided')}><Icon name="void" size={14} /></span>}</span> },
    { key: 'time', label: period.kind === 'day' ? t('payColTime') : t('paidOn'), name: t('paidOn'), width: period.kind === 'day' ? '7%' : '11%', ltr: true, sort: 'paid_on', text: (p) => p.paid_on, render: (p) => (period.kind === 'day' ? timeOf(p) : p.paid_on) },
    { key: 'payer', label: t('payPayer'), width: period.kind === 'day' ? '27%' : '24%', text: (p) => [p.payer_no, p.payer_name].filter(Boolean).join(' · '), render: (p) => payerCell(p) },
    { key: 'payerSide', label: t('payPayerSide'), width: '10%', hidden: true, text: (p) => (p.payer === 'engineer' ? t('engineers') : t('bureaus')), render: (p) => (p.payer === 'engineer' ? t('engineers') : t('bureaus')) },
    { key: 'type', label: t('type'), width: period.kind === 'day' ? '25%' : '24%', text: (p) => typeName(p), render: (p) => typeCell(p) },
    { key: 'year', label: t('forYear'), width: '8%', ltr: true, hidden: true, text: (p) => p.for_year ?? '', render: (p) => p.for_year ?? '' },
    { key: 'project', label: t('project'), width: '16%', hidden: true, text: (p) => (p.project_name ? `${p.project_code} · ${p.project_name}` : ''), render: (p) => p.project_name && p.project_code && <><Code c={p.project_code} /> {p.project_name}</> },
    { key: 'amount', label: t('payColAmount'), width: '14%', ltr: true, bold: true, sort: 'amount', groupable: false, text: (p) => `${number(Number(p.amount))} ${p.currency}`, render: (p) => <span style={p.voided ? { textDecoration: 'line-through' } : undefined}>{money(p.amount, p.currency)}</span> },
    { key: 'iqd', label: `${t('amount')} IQD`, width: '11%', ltr: true, hidden: true, groupable: false, text: (p) => amountIn('IQD')(p) || null, sum: amountIn('IQD'), render: (p) => (amountIn('IQD')(p) ? number(amountIn('IQD')(p)) : '') },
    { key: 'usd', label: `${t('amount')} USD`, width: '10%', ltr: true, hidden: true, groupable: false, text: (p) => amountIn('USD')(p) || null, sum: amountIn('USD'), render: (p) => (amountIn('USD')(p) ? number(amountIn('USD')(p)) : '') },
    { key: 'currency', label: t('currency'), width: '7%', hidden: true, text: (p) => p.currency, render: (p) => p.currency },
    { key: 'by', label: t('payRecordedBy'), width: '15%', text: (p) => p.created_by_name ?? '', render: (p) => p.created_by_name ?? <span className="muted">{t('payUnknownUser')}</span> },
    { key: 'handed', label: t('payHandedBy'), width: '13%', hidden: true, text: (p) => p.paid_by_name ?? '', render: (p) => p.paid_by_name ?? '' },
    { key: 'state', label: t('status'), width: '9%', hidden: true, text: (p) => (p.voided ? t('payVoided') : ''), render: (p) => (p.voided ? <span className="c-red">{t('payVoided')}</span> : '') },
    { key: 'note', label: t('note'), width: '16%', hidden: true, groupable: false, text: (p) => p.note ?? '', render: (p) => p.note ?? '' },
  ];
  const grid = useGrid('payments', allColumns);
  const { list, rows, total, lastPage, loadAll } = useListRows({ queryKey: 'payments', path: '/payments', query, page, perPage: PER_PAGE, grid });
  const { selected, setSelected, chosen } = useListSelection(rows, (p) => p.id, null);
  const exporter = useGridExport<Payment>();
  const totalsQuery: Query = { payer: side, from: period.from, to: period.to, type_id: filters.type || undefined, created_by: filters.user || undefined, currency: filters.currency || undefined };
  const totals = useQuery({
    queryKey: ['payment-totals', totalsQuery],
    queryFn: () => api.get<Single<PaymentTotals>>('/payments/totals', totalsQuery).then((r) => r.data),
    placeholderData: keepPreviousData,
  });
  // Per side counts for the pane, whatever side is shown.
  const sideTotals = useQuery({
    queryKey: ['payment-totals', 'sides', period.from, period.to],
    queryFn: () => api.get<Single<PaymentTotals>>('/payments/totals', { from: period.from, to: period.to }).then((r) => r.data),
    placeholderData: keepPreviousData,
  });


  // Staff who recorded payments in this period, for the filter.
  const staff = (sideTotals.data?.by_user ?? []).filter((u) => u.user_id !== null);

  const payerCell = (p: Payment) => (
    <span className="row" style={{ gap: 6, minWidth: 0, maxWidth: 240 }} title={p.payer_name ?? undefined}>
      <Icon name={p.payer === 'engineer' ? 'user' : 'building'} size={14} className="c-gray" />
      <span className="muted ltr">{p.payer_no}</span>
      <span style={{ overflow: 'hidden', textOverflow: 'ellipsis' }}>· {p.payer_name}</span>
    </span>
  );
  const typeCell = (p: Payment) => {
    const d = detail(p);
    return <div style={{ maxWidth: 220, overflow: 'hidden', textOverflow: 'ellipsis' }} title={d ? `${typeName(p)} · ${d}` : undefined}>{typeName(p)}{d && <span className="muted"> · <bdi dir={p.project_name ? 'rtl' : 'auto'}>{d}</bdi></span>}</div>;
  };

  const openPayer = (p: Payment) => (p.payer === 'engineer' ? p.engineer_id && openEngineer(p.engineer_id) : p.bureau_id && openBureau(p.bureau_id, 'payments'));
  const samePayer = (p: Payment) => payments.newPayment(
    p.payer === 'engineer'
      ? { engineer: { id: p.engineer_id!, ref: { keu_id: p.payer_no ?? 0, full_name: p.payer_name ?? '' } } }
      : { bureau: { id: p.bureau_id!, keu_id: p.payer_no ?? 0, name: p.payer_name ?? '' } },
  );
  const canNewFor = (p: Payment) => can(p.payer === 'engineer' ? 'payments.engineers.create' : 'payments.bureaus.create');
  const rowMenu = (p: Payment, x: number, y: number) => menu.open({
    x, y, head: `${t('payColReceipt')} ${p.receipt_no ?? '—'} · ${p.payer_name ?? ''}`,
    items: [
      { label: t('payPrintReceipt'), icon: 'receipt', shortcut: 'Ctrl+P', onSelect: () => payments.receipt(p) },
      { label: t('payCopyNo'), icon: 'copy', tone: 'gray', disabled: !p.receipt_no, onSelect: () => { void copyText(p.receipt_no ?? ''); toast(t('copied')); } },
      { separator: true },
      p.payer === 'engineer'
        ? { label: t('payOpenEngineer'), icon: 'user', onSelect: () => openPayer(p) }
        : { label: t('payOpenBureau'), icon: 'building', disabled: !can('bureaus.view'), onSelect: () => openPayer(p) },
      ...(p.project_id ? [{ label: t('payOpenProject'), icon: 'project' as const, disabled: !can('supervision.view'), onSelect: () => openProject(p.project_id!) }] : []),
      { label: t('payNew'), icon: 'money', tone: 'green', disabled: !canNewFor(p), onSelect: () => samePayer(p) },
      { separator: true },
      { label: w('editDots'), icon: 'edit', disabled: !canEdit(p), onSelect: () => payments.editPayment(p) },
      { label: t('payVoidDots'), icon: 'void', danger: true, disabled: !canVoid || p.voided, onSelect: () => payments.voidPayment(p) },
    ],
  });

  useShortcut(keys.ctrl('n'), () => payments.newPayment(), canCreate);
  useShortcut(keys.ctrl('p'), () => chosen && payments.receipt(chosen), !!chosen);
  useShortcut(keys.plain('F5'), () => { void list.refetch(); void totals.refetch(); });
  useShortcut(keys.ctrl('f'), search.focus);

  const chips: ListChip[] = [
    filters.type && { key: 'type', text: `${t('payType')}: ${lookups.label('payment-types', Number(filters.type))}`, onClear: () => setFilters({ ...filters, type: '' }) },
    filters.user && { key: 'user', text: `${t('payRecordedBy')}: ${staff.find((u) => String(u.user_id) === filters.user)?.name ?? user?.name ?? ''}`, onClear: () => setFilters({ ...filters, user: '' }) },
    filters.currency && { key: 'currency', text: `${t('currency')}: ${filters.currency}`, onClear: () => setFilters({ ...filters, currency: '' }) },
  ].filter(Boolean) as ListChip[];
  /** Every payment of the list as filtered now, for Excel and PDF. */
  const source = () => ({
    title: `${t('payments')} · ${allDates ? t('payAllDates') : period.kind === 'day' ? period.from : `${period.from} → ${period.to}`}`,
    fileName: `${lang === 'en' ? 'payments' : 'پارەدانەکان'}-${period.from}_${period.to}`,
    subtitle: describeFilters(t('search'), search.text, [
      ...(payer !== 'all' ? [{ key: 'payer', text: `${t('payPayer')}: ${payer === 'engineer' ? t('engineers') : t('bureaus')}`, onClear: () => {} }] : []),
      ...(voidOnly ? [{ key: 'void', text: t('payVoidOnly'), onClear: () => {} }] : []),
      ...chips,
    ]),
    grid, total, rows: loadAll,
  });

  const tot = totals.data;
  const cur = (c: 'IQD' | 'USD') => tot?.currencies.find((x) => x.currency === c);
  const receiptsCount = (tot?.by_payer.engineer ?? 0) + (tot?.by_payer.bureau ?? 0);
  const sideCount = (s: 'engineer' | 'bureau') => sideTotals.data?.by_payer[s] ?? 0;
  const word = (n: number) => (n === 1 ? t('payReceiptWord') : t('payReceiptsWord'));
  const stat = (label: string, value: ReactNode, sub: ReactNode, color: string) => (
    <div className="card pay-stat">
      <span className="muted" style={{ fontSize: 12 }}>{label}</span>
      <span className="v" style={{ color }}>{value}</span>
      <span className="muted" style={{ fontSize: 11.5 }}>{sub}</span>
    </div>
  );
  const periodLabel = period.kind === 'day'
    ? <>{period.from === today() ? `${t('payToday')} · ` : ''}<span className="ltr">{period.from}</span></>
    : <span className="ltr">{period.from} → {period.to}</span>;
  const [prev, next] = dir === 'rtl' ? (['chevr', 'chevl'] as const) : (['chevl', 'chevr'] as const);
  const isToday = (k: Period['kind']) => period.kind === k && period.from === periodAt(k as Exclude<Period['kind'], 'range'>).from;
  const filterCount = [filters.type, filters.user, filters.currency].filter(Boolean).length;

  return (
    <>
      <Ribbon>
        <RibbonGroup label={t('rbPayment')}>
          <RibbonButton icon="money" tone="green" label={t('payRbNew')} onClick={() => payments.newPayment()} disabled={!canCreate} shortcut="Ctrl+N" />
          <RibbonButton icon="receipt" label={t('payRbReceipt')} onClick={() => chosen && payments.receipt(chosen)} disabled={!chosen} shortcut="Ctrl+P" />
          <RibbonButton icon="edit" label={w('edit')} onClick={() => chosen && payments.editPayment(chosen)} disabled={!chosen || !canEdit(chosen)} />
          <RibbonButton icon="void" tone="red" label={t('payRbVoid')} onClick={() => chosen && payments.voidPayment(chosen)} disabled={!chosen || chosen.voided || !canVoid} />
          <RibbonButton icon="tag" label={t('payRbTypes')} onClick={() => payments.paymentTypes()} />
        </RibbonGroup>
        <RibbonGroup label={t('payPeriod')}>
          <RibbonColumn>
            <RibbonSmall icon="calendar" tone="blue" label={t('payToday')} pressed={isToday('day')} onClick={() => setPeriod(periodAt('day'))} />
            <RibbonSmall icon="calendar" tone="blue" label={t('payWeek')} pressed={isToday('week')} onClick={() => setPeriod(periodAt('week'))} />
            <RibbonSmall icon="calendar" tone="blue" label={t('payMonth')} pressed={isToday('month')} onClick={() => setPeriod(periodAt('month'))} />
          </RibbonColumn>
          <RibbonColumn>
            <RibbonSmall icon="calendar" tone="blue" label={t('payYear')} pressed={isToday('year')} onClick={() => setPeriod(periodAt('year'))} />
            <RibbonSmall icon="filter" label={t('payRange')} pressed={period.kind === 'range'} onClick={() => setRange({ from: period.from, to: period.to })} />
          </RibbonColumn>
        </RibbonGroup>
        <RibbonGroup label={t('payTotalsGroup')}>
          <RibbonButton icon="chart" label={t('payRbDay')} onClick={() => payments.dayTotals(period.kind === 'day' ? period.from : today())} />
        </RibbonGroup>
        <RibbonGroup label={t('data')}>
          <RibbonButton icon="refresh" label={t('rbRefresh')} onClick={() => { void list.refetch(); void totals.refetch(); }} shortcut="F5" />
        </RibbonGroup>
        <ExportRibbonGroup exporter={exporter} source={source} total={total} printShortcut={false} />
        <RibbonGroup label={t('view')}>
          <RibbonColumn>
            <RibbonSmall icon="filter" tone="blue" label={t('rbFilters')} pressed={showFilters} onClick={() => setShowFilters(!showFilters)} />
            <RibbonSmall icon="eye" tone="blue" label={t('rbPreview')} pressed={showPreview} onClick={() => setShowPreview(!showPreview)} />
          </RibbonColumn>
        </RibbonGroup>
      </Ribbon>
      <StatusText>{number(total)} {allDates ? t('results') : t('payStatusCount')}{chosen ? ` · ${t('selected')}: ${t('payColReceipt')} ${chosen.receipt_no ?? '—'}` : ''}</StatusText>

      {showFilters && (
        <Pane width={220}>
          <PaneTitle>{t('payPayer')}</PaneTitle>
          <div style={{ padding: '0 6px' }} className="col">
            <NavItem icon="list" label={t('payAll')} active={payer === 'all'} onClick={() => setPayer('all')} count={number(sideCount('engineer') + sideCount('bureau'))} />
            {canEngineers && <NavItem icon="user" label={t('engineers')} active={payer === 'engineer'} onClick={() => setPayer('engineer')} count={number(sideCount('engineer'))} />}
            {canBureaus && <NavItem icon="building" label={t('bureaus')} active={payer === 'bureau'} onClick={() => setPayer('bureau')} count={number(sideCount('bureau'))} />}
          </div>
          <PaneTitle>{t('payShow')}</PaneTitle>
          <div style={{ padding: '0 6px' }} className="col">
            <NavItem icon="void" label={t('payVoidOnly')} active={voidOnly} onClick={() => setVoidOnly(!voidOnly)} count={number(sideTotals.data?.voided.count ?? 0)} />
          </div>
          <PaneTitle action={filterCount > 0 && <button type="button" className="small" style={{ border: 'none', background: 'none', color: 'var(--accent)', cursor: 'pointer' }} onClick={() => setFilters(NO_FILTERS)}>{t('clear')}</button>}>
            {t('filters')}
          </PaneTitle>
          <div className="col" style={{ padding: '0 12px 12px', gap: 10 }}>
            <LookupPicker label={t('payType')} type="payment-types" value={filters.type} onValue={(v) => setFilters({ ...filters, type: v })} emptyLabel={t('all')}
              filter={(e) => (payer === 'engineer' ? e.applies_to === 'engineer' : payer === 'bureau' ? e.applies_to !== 'engineer' : true)} />
            <SelectField label={t('payRecordedBy')} value={filters.user} onValue={(v) => setFilters({ ...filters, user: v })} placeholder={t('all')}
              options={[...staff.map((u) => ({ value: String(u.user_id), label: u.name ?? '' })), ...(user && !staff.some((u) => u.user_id === user.id) ? [{ value: String(user.id), label: user.name }] : [])]} />
            <SelectField label={t('currency')} value={filters.currency} onValue={(v) => setFilters({ ...filters, currency: v })} placeholder={t('all')}
              options={[{ value: 'IQD', label: 'IQD' }, { value: 'USD', label: 'USD' }]} />
          </div>
        </Pane>
      )}

      <ListFrame
        search={<>
          <div className="row" style={{ gap: 4 }}>
            <Button size="sm" aria-label="‹" disabled={allDates} onClick={() => setPeriod(shiftPeriod(period, -1))}><Icon name={prev} size={16} /></Button>
            <span className="chip info pay-period">{allDates ? t('payAllDates') : periodLabel}</span>
            <Button size="sm" aria-label="›" disabled={allDates || period.to >= today()} onClick={() => setPeriod(shiftPeriod(period, 1))}><Icon name={next} size={16} /></Button>
          </div>
          <ListSearchBox search={search} placeholder={t('paySearch')} width={300} />
        </>}
        chips={chips}
        fetching={list.isFetching}
        total={total}
        exporter={exporter}
        source={source}
        above={<>
        {!allDates && <div className="pay-stats">
          {stat(t('payIqdTotal'), money(cur('IQD')?.total ?? 0, 'IQD'), `${number(cur('IQD')?.count ?? 0)} ${word(cur('IQD')?.count ?? 0)}`, 'var(--c-green)')}
          {stat(t('payUsdTotal'), money(cur('USD')?.total ?? 0, 'USD'), `${number(cur('USD')?.count ?? 0)} ${word(cur('USD')?.count ?? 0)}`, 'var(--accent)')}
          {stat(t('payReceipts'), number(receiptsCount), `${number(tot?.by_payer.engineer ?? 0)} ${t('payEngineersWord')} · ${number(tot?.by_payer.bureau ?? 0)} ${t('payBureausWord')}`, 'var(--text)')}
          {stat(t('payVoided'), number(tot?.voided.count ?? 0), t('payNotCounted'), 'var(--c-red)')}
        </div>}
        </>}
        grid={grid}
        pager={{ page, lastPage, perPage: PER_PAGE, onPage: setPage }}
        table={{
          label: t('payments'), rows, rowKey: (p) => p.id, selected, onSelect: (p) => setSelected(p.id), onOpen: (p) => payments.receipt(p),
          onContextMenu: rowMenu, sort, onSort: setSort, dim: (p) => p.voided, loading: list.isLoading, empty: t('payNoPayments'),
        }}
      />

      {showPreview && (
        <Pane width={270} side="end">
          {chosen ? (
            <Preview p={chosen} canVoid={canVoid} onEdit={canEdit(chosen) ? () => payments.editPayment(chosen) : undefined} onReceipt={() => payments.receipt(chosen)} onVoid={() => payments.voidPayment(chosen)} onPayer={() => openPayer(chosen)} />
          ) : <div className="empty">{t('selectARow')}</div>}
        </Pane>
      )}

      <Menu state={menu.state} onClose={menu.close} />
      {range && (
        <Dialog title={t('payRangeTitle')} icon="calendar" width={420} onClose={() => setRange(null)}
          footer={<><span className="grow" /><Button onClick={() => setRange(null)}>{t('cancel')}</Button>
            <Button variant="primary" disabled={!range.from || !range.to || range.from > range.to} onClick={() => { setPeriod({ kind: 'range', from: range.from, to: range.to }); setRange(null); }}>{t('payApply')}</Button></>}>
          <div className="form-grid cols-2" style={{ padding: 0 }}>
            <DateField label={t('payFrom')} value={range.from} onValue={(v) => setRange({ ...range, from: v })} />
            <DateField label={t('payTo')} value={range.to} onValue={(v) => setRange({ ...range, to: v })} />
          </div>
        </Dialog>
      )}
    </>
  );
}

function Preview({ p, canVoid, onEdit, onReceipt, onVoid, onPayer }: { p: Payment; canVoid: boolean; onEdit?: () => void; onReceipt: () => void; onVoid: () => void; onPayer: () => void }) {
  const { t } = useI18n();
  const money = useMoney();
  const typeName = usePaymentType();
  const w = useEditText();
  const facts: [string, ReactNode][] = [
    [t('payPayer'), <button type="button" className="linkish" onClick={onPayer}><span className="ltr">{p.payer_no}</span> · {p.payer_name}</button>],
    [t('type'), typeName(p)],
    ...(p.project_name ? [[t('project'), <><Code c={p.project_code ?? ''} /> {p.project_name}</>] as [string, ReactNode]] : []),
    ...(p.for_year && !p.project_name ? [[t('forYear'), `${p.years && p.years.length > 1 ? p.years.join(', ') : p.for_year}${p.installment_no ? ` · ${t('payInst')} ${p.installment_no}` : ''}`] as [string, ReactNode]] : []),
    [t('paidOn'), <span className="ltr">{p.paid_on}</span>],
    [t('payRecordedAt'), <span className="ltr">{p.created_at?.slice(0, 16)}</span>],
    [t('payRecordedBy'), p.created_by_name ?? t('payUnknownUser')],
    ...(p.paid_by_name ? [[t('payHandedBy'), p.paid_by_name] as [string, ReactNode]] : []),
    ...(p.note ? [[t('note'), <span style={{ whiteSpace: 'pre-wrap' }}>{p.note}</span>] as [string, ReactNode]] : []),
    ...(p.correction ? [[w('correctedBy'), `${p.correction.by_name ?? ''} · ${p.correction.at.slice(0, 10)}`] as [string, ReactNode], [w('oldAmount'), <span className="ltr">{money(p.correction.old_amount, p.currency)}</span>] as [string, ReactNode], [t('payVoidReason'), p.correction.reason] as [string, ReactNode]] : []),
    ...(p.voided ? [[t('payVoidedBy'), `${p.voided_by_name ?? ''} · ${p.voided_at?.slice(0, 10) ?? ''}`] as [string, ReactNode], [t('payVoidReason'), <span className="c-red">{p.void_reason}</span>] as [string, ReactNode]] : []),
  ];
  return (
    <>
      <div className="col" style={{ padding: '18px 16px 12px', alignItems: 'center', gap: 6, borderBottom: '1px solid var(--line-2)' }}>
        <span className="muted small">{t('payColReceipt')}</span>
        <span className="ltr" style={{ fontSize: 22, fontWeight: 700 }}>{p.receipt_no ?? '—'}</span>
        {p.voided ? <Chip tone="bad">{t('payVoided')}</Chip> : p.correction ? <Chip tone="info">{w('corrected')}</Chip> : <Chip tone="ok">{t('payRecorded')}</Chip>}
        <span className="ltr" style={{ fontSize: 18, fontWeight: 700, marginTop: 6, color: p.voided ? 'var(--faint)' : 'var(--c-green)', textDecoration: p.voided ? 'line-through' : undefined }}>{money(p.amount, p.currency)}</span>
      </div>
      <dl style={{ margin: 0, padding: '12px 16px', display: 'grid', gridTemplateColumns: '92px minmax(0, 1fr)', gap: '9px 10px', fontSize: 12.5 }}>
        {facts.map(([k, v]) => (
          <div key={k} style={{ display: 'contents' }}>
            <dt className="muted">{k}</dt>
            <dd style={{ margin: 0, minWidth: 0 }}>{v || '—'}</dd>
          </div>
        ))}
      </dl>
      <div style={{ padding: '6px 16px 16px', display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: 8 }}>
        <Button variant="primary" icon="print" onClick={onReceipt}>{t('payRbReceipt')}</Button>
        {onEdit && <Button icon="edit" onClick={onEdit}>{w('edit')}</Button>}
        <Button icon="void" disabled={!canVoid || p.voided} onClick={onVoid} style={{ color: 'var(--c-red)' }}>{t('payRbVoid')}</Button>
      </div>
    </>
  );
}
