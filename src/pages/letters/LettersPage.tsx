import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { useQuery } from '@tanstack/react-query';
import { api, type Query, type Single } from '../../lib/api';
import { useAuth } from '../../lib/auth';
import { useI18n } from '../../lib/i18n';
import { useSettings } from '../../lib/settings';
import { useLookups } from '../../lib/lookups';
import { useListSearch } from '../../lib/listSearch';
import { useDocument, useShortcut, keys } from '../../shell/docs';
import { Ribbon, RibbonButton, RibbonColumn, RibbonGroup, RibbonSmall } from '../../shell/ribbon';
import { StatusText } from '../../shell/StatusText';
import { Button, SelectField } from '../../ui/controls';
import { useGrid, type Column } from '../../ui/DataTable';
import { describeFilters, ExportRibbonGroup, ListFrame, ListSearchBox, useListRows, useListSelection, type ListChip } from '../../ui/ListFrame';
import { useGridExport } from '../../ui/gridExport';
import { Highlight } from '../../ui/Highlight';
import { Icon } from '../../ui/Icon';
import { NavItem, Pane, PaneTitle } from '../../ui/layout';
import { Menu, useMenu } from '../../ui/popups';
import { LetterSheet } from './LetterSheet';
import { sheetOf, statusChip, useLetterDialog } from './LetterDialog';
import { useLetterSetup } from './LetterSetup';
import { useRecipients, useTemplates, type Letter, type LetterRow, type LetterStatus } from './letters';
import { useLetterText } from './text';

type View = 'all' | LetterStatus | 'waiting';
type Period = 'month' | 'year' | 'all';
type Filters = { template: string; recipient: string; owner: string };
const NO_FILTERS: Filters = { template: '', recipient: '', owner: '' };

export function LettersPage() {
  const l = useLetterText();
  const lookups = useLookups();
  const { t, number, lang } = useI18n();
  const { can } = useAuth();
  const { pageSize: PER_PAGE } = useSettings();
  const openLetter = useLetterDialog();
  const openSetup = useLetterSetup();
  const menu = useMenu();
  const templates = useTemplates().data ?? [];
  const recipients = useRecipients().data ?? [];
  useDocument(l('ltLetters'), 'letter');

  const search = useListSearch({ storageKey: 'keu.letterSearchScope' });
  const [view, setView] = useState<View>('all');
  const [period, setPeriod] = useState<Period>('year');
  const [filters, setFilters] = useState<Filters>(NO_FILTERS);
  const [sort, setSort] = useState('-number');
  const [page, setPage] = useState(1);
  const [showFilters, setShowFilters] = useState(true);
  const [showPreview, setShowPreview] = useState(true);
  useEffect(() => setPage(1), [search.text, view, period, filters, sort]);

  const query: Query = useMemo(() => ({
    q: search.text, sort, period,
    status: view === 'all' ? undefined : view,
    template_id: filters.template || undefined,
    recipient_id: filters.recipient || undefined,
    owner_type: filters.owner || undefined,
  }), [search.text, sort, view, period, filters]);

  const counts = useQuery({ queryKey: ['letters', 'counts', period], queryFn: () => api.get<Single<Record<View, number>>>('/letters/counts', { period }).then((r) => r.data) }).data;

  const stText: Record<LetterStatus, string> = { draft: l('ltDraft'), issued: l('ltIssued'), delivered: l('ltDelivered'), cancelled: l('ltCancelled') };
  const columns: Column<LetterRow>[] = [
    { key: 'number', label: l('ltNumber'), width: '10%', sort: 'number', ltr: true, bold: true, text: (x) => x.number ?? '', render: (x) => x.number ?? <span className="muted">—</span> },
    { key: 'date', label: l('ltDate'), width: '11%', sort: 'date', ltr: true, text: (x) => x.date, render: (x) => x.date },
    { key: 'person', label: l('ltFor'), width: '21%', text: (x) => x.person_name, render: (x) => (
      <span className="row" style={{ gap: 6 }}>
        <Icon name={x.owner_type === 'bureau' ? 'building' : 'user'} size={14} />
        {x.engineer && <span className="muted ltr">{x.engineer.keu_id}</span>}
        {x.bureau && <span className="muted ltr">{x.bureau.keu_id}</span>}
        <Highlight text={x.person_name} q={search.text} />
      </span>) },
    { key: 'template', label: l('ltTemplate'), width: '15%', text: (x) => x.template_name ?? l('ltNoTemplate'), render: (x) => x.template_name ?? <span className="muted">{l('ltNoTemplate')}</span> },
    { key: 'recipient', label: l('ltRecipient'), width: '18%', text: (x) => x.recipient, render: (x) => <Highlight text={x.recipient} q={search.text} /> },
    { key: 'subject', label: l('ltSubject'), width: '12%', hidden: true, text: (x) => x.subject, render: (x) => x.subject },
    { key: 'office', label: l('ltSentFrom'), width: '11%', hidden: true, text: (x) => (x.branch_id ? lookups.label('branches', x.branch_id) : l('ltHeadOffice')), render: (x) => (x.branch_id ? lookups.label('branches', x.branch_id) : l('ltHeadOffice')) },
    { key: 'staff', label: l('ltStaff'), width: '11%', text: (x) => x.issued_by ?? x.created_by, render: (x) => x.issued_by ?? x.created_by },
    { key: 'valid', label: l('ltValidUntil'), width: '9%', hidden: true, ltr: true, text: (x) => x.valid_until ?? '', render: (x) => x.valid_until ?? '' },
    { key: 'status', label: t('status'), width: '14%', text: (x) => stText[x.status], render: (x) => statusChip(x.status, l) },
  ];
  const grid = useGrid('letters', columns);
  const { list, rows, total, lastPage, loadAll } = useListRows({ queryKey: 'letters', path: '/letters', query, page, perPage: PER_PAGE, grid });
  const { selected, setSelected, chosen } = useListSelection(rows, (x) => x.id, null);
  const exporter = useGridExport<LetterRow>();

  const rowMenu = (x: LetterRow, cx: number, cy: number) => menu.open({
    x: cx, y: cy, head: <span><span className="ltr">{x.number ?? l('ltDraft')}</span> · {x.person_name}</span>,
    items: [
      { label: l('ltRbOpen'), icon: 'eye', shortcut: 'Enter', onSelect: () => openLetter({ id: x.id }) },
      { label: l('ltRbPrint'), icon: 'print', disabled: x.status === 'cancelled' || x.status === 'draft', onSelect: () => openLetter({ id: x.id, action: 'print' }) },
      { label: 'PDF', icon: 'pdf', disabled: x.status === 'draft', onSelect: () => openLetter({ id: x.id, action: 'pdf' }) },
      { separator: true },
      { label: l('ltRbDelivered'), icon: 'check', disabled: x.status !== 'issued' || !can('letters.create'), onSelect: () => openLetter({ id: x.id, action: 'deliver' }) },
      { label: l('ltRbCopy'), icon: 'copy', disabled: !can('letters.create'), onSelect: () => openLetter({ new: true, copyOf: x.id }) },
      { separator: true },
      { label: l('ltRbCancel'), icon: 'void', danger: true, disabled: x.status === 'cancelled' || x.status === 'draft' || !can('letters.cancel'), onSelect: () => openLetter({ id: x.id, action: 'cancel' }) },
    ],
  });

  useShortcut(keys.ctrl('n'), () => openLetter({ new: true }), can('letters.create'));
  useShortcut(keys.plain('F5'), () => void list.refetch());
  useShortcut(keys.ctrl('f'), search.focus);

  const chips: ListChip[] = ([
    filters.template && ['template', `${l('ltTemplate')}: ${templates.find((x) => String(x.id) === filters.template)?.name ?? ''}`],
    filters.recipient && ['recipient', `${l('ltRecipient')}: ${recipients.find((x) => String(x.id) === filters.recipient)?.name ?? ''}`],
    filters.owner && ['owner', `${l('ltFor')}: ${filters.owner === 'engineer' ? l('ltForEngineers') : filters.owner === 'bureau' ? l('ltForBureaus') : l('ltOther')}`],
  ].filter(Boolean) as [keyof Filters, string][]).map(([key, text]) => ({ key, text, onClear: () => setFilters({ ...filters, [key]: '' }) }));
  const source = () => ({ title: l('ltRegister'), fileName: lang === 'en' ? 'letters' : 'نووسراوەکان', subtitle: describeFilters(t('search'), search.text, chips), grid, total, rows: loadAll });
  const filterCount = Object.values(filters).filter(Boolean).length;

  return (
    <>
      <Ribbon>
        <RibbonGroup label={l('ltLetter')}>
          <RibbonButton changes icon="letter" label={l('ltRbNew')} onClick={() => openLetter({ new: true })} disabled={!can('letters.create')} shortcut="Ctrl+N" />
          <RibbonButton icon="eye" label={l('ltRbOpen')} onClick={() => chosen && openLetter({ id: chosen.id })} disabled={!chosen} shortcut="Enter" />
        </RibbonGroup>
        <RibbonGroup label={l('ltSelected')}>
          <RibbonButton icon="print" label={l('ltRbPrint')} onClick={() => chosen && openLetter({ id: chosen.id, action: 'print' })} disabled={!chosen || chosen.status === 'draft' || chosen.status === 'cancelled'} />
          <RibbonColumn>
            <RibbonSmall icon="check" label={l('ltRbDelivered')} onClick={() => chosen && openLetter({ id: chosen.id, action: 'deliver' })} disabled={chosen?.status !== 'issued' || !can('letters.create')} />
            <RibbonSmall icon="copy" label={l('ltRbCopy')} onClick={() => chosen && openLetter({ new: true, copyOf: chosen.id })} disabled={!chosen || !can('letters.create')} />
            <RibbonSmall icon="void" tone="red" label={l('ltRbCancel')} onClick={() => chosen && openLetter({ id: chosen.id, action: 'cancel' })} disabled={!chosen || chosen.status === 'cancelled' || chosen.status === 'draft' || !can('letters.cancel')} />
          </RibbonColumn>
        </RibbonGroup>
        <RibbonGroup label={l('ltSetupGroup')}>
          <RibbonButton icon="doc" label={l('ltRbTemplates')} onClick={() => openSetup('templates')} disabled={!can('letters.templates')} />
          <RibbonColumn>
            <RibbonSmall icon="building" label={l('ltRecipients')} onClick={() => openSetup('recipients')} disabled={!can('letters.templates')} />
            <RibbonSmall icon="stamp" label={l('ltSigners')} onClick={() => openSetup('signers')} disabled={!can('letters.templates')} />
            <RibbonSmall icon="tag" label={l('ltNumbering')} onClick={() => openSetup('numbering')} disabled={!can('letters.templates')} />
          </RibbonColumn>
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
      <StatusText>{number(total)} {l('ltLettersWord')}{chosen ? ` · ${t('selected')}: ${chosen.number ?? l('ltDraft')}` : ''}</StatusText>

      {showFilters && (
        <Pane width={236}>
          <PaneTitle>{l('ltViews')}</PaneTitle>
          <div style={{ padding: '0 6px' }} className="col">
            <NavItem icon="list" label={l('ltAll')} count={counts?.all} active={view === 'all'} onClick={() => setView('all')} />
            <NavItem icon="edit" label={l('ltDrafts')} count={counts?.draft} active={view === 'draft'} onClick={() => setView('draft')} />
            <NavItem icon="clock" label={l('ltWaiting')} count={counts?.waiting} active={view === 'waiting'} onClick={() => setView('waiting')} />
            <NavItem icon="check" label={l('ltDelivered')} count={counts?.delivered} active={view === 'delivered'} onClick={() => setView('delivered')} />
            <NavItem icon="void" label={l('ltCancelled')} count={counts?.cancelled} active={view === 'cancelled'} onClick={() => setView('cancelled')} />
          </div>
          <PaneTitle action={filterCount > 0 && <button type="button" className="small" style={{ border: 'none', background: 'none', color: 'var(--accent)', cursor: 'pointer' }} onClick={() => setFilters(NO_FILTERS)}>{t('clear')}</button>}>
            {t('filters')}
          </PaneTitle>
          <div className="col" style={{ padding: '0 12px 12px', gap: 10 }}>
            <SelectField label={l('ltPeriod')} value={period} onValue={(v) => setPeriod(v as Period)} options={[{ value: 'month', label: l('ltThisMonth') }, { value: 'year', label: l('ltThisYear') }, { value: 'all', label: l('ltAllTime') }]} />
            <SelectField label={l('ltFor')} value={filters.owner} onValue={(v) => setFilters({ ...filters, owner: v })} placeholder={t('all')} options={[{ value: 'engineer', label: l('ltForEngineers') }, { value: 'bureau', label: l('ltForBureaus') }, { value: 'other', label: l('ltOther') }]} />
            <SelectField label={l('ltTemplate')} value={filters.template} onValue={(v) => setFilters({ ...filters, template: v })} placeholder={t('all')} options={templates.map((x) => ({ value: String(x.id), label: lang === 'en' ? x.name_en || x.name : x.name }))} />
            <SelectField label={l('ltRecipient')} value={filters.recipient} onValue={(v) => setFilters({ ...filters, recipient: v })} placeholder={t('all')} options={recipients.map((x) => ({ value: String(x.id), label: x.name }))} />
          </div>
        </Pane>
      )}

      <ListFrame
        search={<ListSearchBox search={search} placeholder={l('ltSearchPh')} width={340} />}
        chips={chips}
        fetching={list.isFetching}
        total={total}
        exporter={exporter}
        source={source}
        grid={grid}
        pager={{ page, lastPage, perPage: PER_PAGE, onPage: setPage }}
        table={{
          label: l('ltRegister'), rows, rowKey: (x) => x.id, selected, onSelect: (x) => setSelected(x.id), onOpen: (x) => openLetter({ id: x.id }),
          onContextMenu: rowMenu, sort, onSort: setSort, loading: list.isLoading, empty: t('noResults'),
        }}
      />

      {showPreview && (
        <Pane width={330} side="end">
          {chosen ? <Preview row={chosen} onOpen={() => openLetter({ id: chosen.id })} /> : <div className="empty">{l('ltSelectRow')}</div>}
        </Pane>
      )}
      <Menu state={menu.state} onClose={menu.close} />
    </>
  );
}

function Preview({ row, onOpen }: { row: LetterRow; onOpen: () => void }) {
  const l = useLetterText();
  const full = useQuery({ queryKey: ['letter', row.id], queryFn: () => api.get<Single<Letter>>(`/letters/${row.id}`).then((r) => r.data) }).data;
  const facts: [string, ReactNode][] = [
    [l('ltFor'), row.person_name],
    [l('ltRecipient'), row.recipient],
    [l('ltSigner'), full?.signer?.name ?? '—'],
    [l('ltIssuedBy'), row.issued_by ?? '—'],
    [l('ltVerifyCode'), <span className="ltr mono">{row.verify_code ?? '—'}</span>],
  ];
  return (
    <div className="col" style={{ minHeight: 0 }}>
      <div className="row" style={{ padding: '12px 14px 8px', gap: 8 }}>
        <b className="ltr" style={{ fontSize: 15 }}>{row.number ?? l('ltDraft')}</b>
        <span className="grow" />
        {statusChip(row.status, l)}
      </div>
      <div className="lt-mini">{full ? <LetterSheet data={sheetOf(full)} scale={0.37} /> : <div style={{ width: 294, height: 415 }} />}</div>
      <dl style={{ margin: 0, padding: '10px 16px', display: 'grid', gridTemplateColumns: '92px minmax(0, 1fr)', gap: '7px 10px', fontSize: 12.5 }}>
        {facts.map(([k, v]) => <div key={k} style={{ display: 'contents' }}><dt className="muted">{k}</dt><dd style={{ margin: 0, minWidth: 0 }}>{v}</dd></div>)}
      </dl>
      <div style={{ padding: '6px 16px 16px' }}><Button variant="primary" icon="eye" onClick={onOpen} style={{ width: '100%' }}>{l('ltRbOpen')}</Button></div>
    </div>
  );
}
