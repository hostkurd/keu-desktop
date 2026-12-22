import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { ApiError, api, type Query } from '../../lib/api';
import { useAuth } from '../../lib/auth';
import { copyText } from '../../lib/clipboard';
import { useI18n } from '../../lib/i18n';
import { useListSearch } from '../../lib/listSearch';
import { useLookups } from '../../lib/lookups';
import { useSettings } from '../../lib/settings';
import { useCardDialog } from '../engineers/MembershipCard';
import { useDocs, useDocument, useShortcut, keys } from '../../shell/docs';
import { Ribbon, RibbonButton, RibbonColumn, RibbonGroup, RibbonSmall } from '../../shell/ribbon';
import { StatusText } from '../../shell/StatusText';
import { Button, Chip } from '../../ui/controls';
import { useGrid, type Column } from '../../ui/DataTable';
import { useGridExport } from '../../ui/gridExport';
import { Highlight } from '../../ui/Highlight';
import { describeFilters, ExportRibbonGroup, ListFrame, ListSearchBox, useListRows, useListSelection, type ListChip } from '../../ui/ListFrame';
import { Icon, type IconName } from '../../ui/Icon';
import { Avatar, NavItem, Pane, PaneTitle } from '../../ui/layout';
import { LookupPicker } from '../../ui/LookupPicker';
import { Menu, MessageBox, useMenu, useToast } from '../../ui/popups';
import { getRegistration, useRefreshRegistrations, useRegCounts, type Registration, type RegistrationRow, type RegStatus, type RegView } from './api';
import { useSettingsDialog } from '../SettingsDialog';
import { DeleteBox, RejectBox, ScanBox } from './boxes';
import { CompleteDialog, type Registered } from './Complete';
import { DeskForm } from './DeskForm';
import { PrintForm } from './PrintForm';
import { useRgText, type RgKey } from './text';

const TONE: Record<RegStatus, 'info' | 'warn' | 'ok' | 'bad'> = { new: 'info', waiting: 'warn', registered: 'ok', rejected: 'bad' };
const KEY: Record<RegStatus, RgKey> = { new: 'notPrinted', waiting: 'waitingS', registered: 'done', rejected: 'rejected' };
const VIEWS: [RegView, IconName, RgKey][] = [['open', 'list', 'open'], ['new', 'print', 'notPrinted'], ['waiting', 'clock', 'waiting'], ['registered', 'check', 'done'], ['rejected', 'void', 'rejected'], ['all', 'grid', 'all']];
const ymd = (s: string | null) => (s ? s.slice(0, 10).replace(/-/g, '/') : '');
const isOpen = (r: RegistrationRow | null) => r?.status === 'new' || r?.status === 'waiting';

type Shown =
  | { kind: 'form'; r: Registration | null }
  | { kind: 'print'; id: number }
  | { kind: 'complete'; r: Registration; rejecting?: boolean }
  | { kind: 'reject'; r: RegistrationRow }
  | { kind: 'delete'; r: RegistrationRow }
  | { kind: 'scan' }
  | { kind: 'done'; x: Registered };

/** New engineers before they have a KEU number: the desk's forms and what each is waiting for. */
export function RegistrationsPage() {
  const w = useRgText();
  const { t, number } = useI18n();
  const { can } = useAuth();
  const mayAdd = can('registrations.create');
  const mayDo = can('registrations.complete');
  const mayEdit = mayAdd || mayDo;
  const lookups = useLookups();
  const { pageSize } = useSettings();
  const toast = useToast();
  const menu = useMenu();
  const { open } = useDocs();
  const openSettings = useSettingsDialog();
  const openCard = useCardDialog();
  const refresh = useRefreshRegistrations();
  useDocument(w('tab'), 'userplus');

  const [view, setView] = useState<RegView>('open');
  const [branch, setBranch] = useState('');
  const [field, setField] = useState('');
  const [page, setPage] = useState(1);
  const [shown, setShown] = useState<Shown | null>(null);
  const close = () => setShown(null);
  const search = useListSearch({ storageKey: 'keu.registrationSearch' });
  useEffect(() => setPage(1), [search.text, view, branch, field]);
  const counts = useRegCounts().data;
  const query: Query = useMemo(() => ({ view, q: search.text || undefined, 'filter[branch_id]': branch, 'filter[field_id]': field }), [view, search.text, branch, field]);

  const columns: Column<RegistrationRow>[] = [
    { key: 'no', label: w('no'), width: '12%', ltr: true, bold: true, text: (r) => r.form_no, render: (r) => <Highlight text={r.form_no} q={search.text} /> },
    { key: 'name', label: w('name'), width: '31%', text: (r) => r.full_name, render: (r) => <span className="row"><Avatar name={r.first_name} size={26} src={r.photo_thumb_url} /><Highlight text={r.full_name} q={search.text} /></span> },
    { key: 'field', label: w('field'), width: '15%', groupable: true, text: (r) => lookups.label('fields', r.field_id), render: (r) => lookups.label('fields', r.field_id) },
    { key: 'phone', label: w('phone'), width: '15%', ltr: true, text: (r) => r.phone, render: (r) => <Highlight text={r.phone} q={search.text.replace(/\s+/g, '')} /> },
    { key: 'date', label: w('date'), width: '13%', ltr: true, text: (r) => ymd(r.created_at), render: (r) => ymd(r.created_at) },
    { key: 'status', label: w('status'), width: '14%', groupable: true, text: (r) => w(KEY[r.status]), render: (r) => (
      <span className="row" style={{ gap: 4 }}><Chip tone={TONE[r.status]}>{w(KEY[r.status])}</Chip>{r.needs_reprint && isOpen(r) && <span title={w('hintReprint')}><Icon name="print" size={14} className="c-amber" /></span>}</span>
    ) },
    { key: 'branch', label: w('branch'), width: '12%', hidden: true, groupable: true, text: (r) => lookups.label('branches', r.branch_id), render: (r) => lookups.label('branches', r.branch_id) },
    { key: 'keu', label: w('keu'), width: '10%', hidden: true, ltr: true, text: (r) => r.keu_id ?? '', render: (r) => r.keu_id },
    { key: 'by', label: w('by'), width: '14%', hidden: true, groupable: true, text: (r) => r.created_by_name ?? '', render: (r) => r.created_by_name },
  ];
  const grid = useGrid('registrations', columns);
  const { list, rows, total, lastPage, loadAll } = useListRows<RegistrationRow>({ queryKey: 'registrations', path: '/registrations', query, page, perPage: pageSize, grid });
  const { selected, setSelected, chosen } = useListSelection(rows, (r) => r.id, null);

  const chips: ListChip[] = [
    ...(branch ? [{ key: 'branch', text: `${w('branch')}: ${lookups.label('branches', Number(branch))}`, onClear: () => setBranch('') }] : []),
    ...(field ? [{ key: 'field', text: `${w('field')}: ${lookups.label('fields', Number(field))}`, onClear: () => setField('') }] : []),
  ];
  const exporter = useGridExport<RegistrationRow>();
  const viewLabel = w(VIEWS.find((x) => x[0] === view)![2]);
  const source = () => ({ title: `${w('tab')} · ${viewLabel}`, fileName: 'registrations', subtitle: describeFilters(t('search'), search.text, chips), grid, total, rows: loadAll });

  /** The whole form as it is now on the server, then its window. */
  const load = async (id: number, next: (r: Registration) => Shown) => {
    try {
      setShown(next(await getRegistration(id)));
    } catch (e) {
      toast(e instanceof ApiError ? e.message : t('error'), 'bad');
    }
  };
  const edit = (r: RegistrationRow) => void load(r.id, (x) => ({ kind: 'form', r: x }));
  const complete = (r: RegistrationRow) => void load(r.id, (x) => ({ kind: 'complete', r: x }));
  const print = (r: RegistrationRow) => setShown({ kind: 'print', id: r.id });
  const openRow = (r: RegistrationRow) => {
    if (r.status === 'waiting' && mayDo) complete(r);
    else if (isOpen(r) && mayEdit) edit(r);
    else if (r.engineer_id && can('engineers.view')) open(`/engineers/${r.engineer_id}`);
    else print(r);
  };
  const reopen = async (r: RegistrationRow) => {
    try {
      await api.post(`/registrations/${r.id}/reopen`);
      await refresh();
      toast(w('reopened'));
    } catch (e) {
      toast(e instanceof ApiError ? e.message : t('error'), 'bad');
    }
  };
  const canDo = (r: RegistrationRow | null) => ({
    edit: mayEdit && isOpen(r), print: !!r, complete: mayDo && r?.status === 'waiting', reject: mayDo && isOpen(r),
    reopen: mayDo && r?.status === 'rejected', remove: can('registrations.delete') && !!r && r.status !== 'registered',
  });
  const may = canDo(chosen);

  const rowMenu = (r: RegistrationRow, x: number, y: number) => {
    const m = canDo(r);
    menu.open({ x, y, head: `${r.form_no} · ${r.full_name}`, items: [
      { label: w('completeLong'), icon: 'check', tone: 'green', shortcut: 'Enter', disabled: !m.complete, onSelect: () => complete(r) },
      { label: w('edit'), icon: 'edit', shortcut: 'F2', disabled: !m.edit, onSelect: () => edit(r) },
      { label: w('print'), icon: 'print', tone: 'blue', shortcut: 'Ctrl+P', onSelect: () => print(r) },
      ...(r.engineer_id ? [{ label: w('openEngineer'), icon: 'user' as const, tone: 'blue' as const, disabled: !can('engineers.view'), onSelect: () => open(`/engineers/${r.engineer_id}`) }] : []),
      { separator: true },
      { label: w('copyNo'), icon: 'copy', tone: 'gray', onSelect: () => { void copyText(r.form_no); toast(t('copied')); } },
      { separator: true },
      r.status === 'rejected'
        ? { label: w('reopen'), icon: 'refresh', tone: 'blue', disabled: !m.reopen, onSelect: () => void reopen(r) }
        : { label: w('rejected'), icon: 'void', danger: true, disabled: !m.reject, onSelect: () => setShown({ kind: 'reject', r }) },
      { label: w('del'), icon: 'trash', danger: true, shortcut: 'Del', disabled: !m.remove, onSelect: () => setShown({ kind: 'delete', r }) },
    ] });
  };

  useShortcut(keys.ctrl('n'), () => setShown({ kind: 'form', r: null }), mayAdd);
  useShortcut(keys.plain('F2'), () => chosen && edit(chosen), may.edit);
  useShortcut(keys.plain('F5'), () => void refresh());
  useShortcut(keys.ctrl('f'), search.focus);
  useShortcut(keys.ctrl('p'), () => chosen && print(chosen), !!chosen);
  useShortcut(keys.plain('Delete'), () => chosen && setShown({ kind: 'delete', r: chosen }), may.remove);

  return (
    <>
      <Ribbon>
        <RibbonGroup label={w('record')}>
          <RibbonButton icon="userplus" label={w('new')} onClick={() => setShown({ kind: 'form', r: null })} shortcut="Ctrl+N" disabled={!mayAdd || !lookups.ready} />
          <RibbonButton icon="edit" label={w('edit')} onClick={() => chosen && edit(chosen)} disabled={!may.edit} shortcut="F2" />
          <RibbonButton icon="print" tone="blue" label={w('print')} onClick={() => chosen && print(chosen)} disabled={!chosen} shortcut="Ctrl+P" />
          <RibbonButton icon="trash" tone="red" label={w('del')} onClick={() => chosen && setShown({ kind: 'delete', r: chosen })} disabled={!may.remove} shortcut="Del" />
        </RibbonGroup>
        <RibbonGroup label={w('next')}>
          <RibbonButton icon="qr" tone="violet" label={w('scan')} onClick={() => setShown({ kind: 'scan' })} />
          <RibbonButton icon="check" tone="green" label={w('complete')} onClick={() => chosen && complete(chosen)} disabled={!may.complete} />
          {chosen?.status === 'rejected'
            ? <RibbonButton icon="refresh" tone="blue" label={w('reopen')} onClick={() => void reopen(chosen)} disabled={!may.reopen} />
            : <RibbonButton icon="void" tone="red" label={w('rejected')} onClick={() => chosen && setShown({ kind: 'reject', r: chosen })} disabled={!may.reject} />}
        </RibbonGroup>
        <ExportRibbonGroup exporter={exporter} source={source} total={total} print={false} />
        <RibbonGroup label={t('data')}>
          <RibbonColumn>
            <RibbonSmall icon="refresh" tone="blue" label={t('rbRefresh')} onClick={() => void refresh()} />
            <RibbonSmall icon="edit" tone="violet" label={w('names')} onClick={() => openSettings('keu-head')} disabled={!can('letters.view')} />
          </RibbonColumn>
        </RibbonGroup>
      </Ribbon>
      <StatusText>{number(total)} {w('recs')}{chosen ? ` · ${chosen.form_no}` : ''}</StatusText>

      <Pane width={236}>
        <PaneTitle>{w('show')}</PaneTitle>
        <div className="col" style={{ padding: '0 6px' }}>{VIEWS.map(([v, icon, k]) => <NavItem key={v} icon={icon} label={w(k)} count={counts?.[v]} active={view === v} onClick={() => setView(v)} />)}</div>
        <PaneTitle>{w('filters')}</PaneTitle>
        <div className="col" style={{ padding: '0 12px', gap: 10 }}>
          <LookupPicker label={w('branch')} type="branches" value={branch} onValue={setBranch} emptyLabel={w('anyBranch')} />
          <LookupPicker label={w('field')} type="fields" value={field} onValue={setField} emptyLabel={w('anyBranch')} filter={(f) => !f.parent_id} />
        </div>
      </Pane>
      <ListFrame search={<ListSearchBox search={search} placeholder={w('search')} width={360} />} chips={chips} fetching={list.isFetching} total={total} exporter={exporter} source={source} grid={grid}
        pager={{ page, lastPage, perPage: pageSize, onPage: setPage }}
        table={{ label: w('tab'), rows, rowKey: (r) => r.id, selected, onSelect: (r) => setSelected(r.id), onOpen: openRow, onContextMenu: rowMenu, loading: list.isLoading, dim: (r) => r.status === 'rejected', empty: t('noResults') }} />
      <Pane width={310} side="end">
        {chosen ? (
          <Preview r={chosen} mayDo={mayDo} mayEdit={mayEdit} onPrint={() => print(chosen)} onComplete={() => complete(chosen)} onEdit={() => edit(chosen)} onReopen={() => void reopen(chosen)}
            onEngineer={can('engineers.view') ? () => open(`/engineers/${chosen.engineer_id}`) : undefined} />
        ) : <div className="empty">{w('select')}</div>}
      </Pane>
      <Menu state={menu.state} onClose={menu.close} />

      {shown?.kind === 'form' && <DeskForm r={shown.r} onClose={close} onSaved={(id, print) => { setSelected(id); setShown(print ? { kind: 'print', id } : null); }} />}
      {shown?.kind === 'print' && <PrintForm id={shown.id} onClose={close} />}
      {shown?.kind === 'complete' && <CompleteDialog r={shown.r} onClose={close} onDone={(x) => setShown({ kind: 'done', x })} onReject={() => setShown({ ...shown, rejecting: true })} />}
      {shown?.kind === 'complete' && shown.rejecting && <RejectBox r={shown.r} onClose={() => setShown({ kind: 'complete', r: shown.r })} onDone={close} />}
      {shown?.kind === 'reject' && <RejectBox r={shown.r} onClose={close} onDone={close} />}
      {shown?.kind === 'delete' && <DeleteBox r={shown.r} onClose={close} />}
      {shown?.kind === 'scan' && <ScanBox onClose={close} onFound={(r) => {
        if (r.status === 'waiting' && mayDo) return setShown({ kind: 'complete', r });
        close();
        setView('all');
        search.setQ(r.form_no);
        setSelected(r.id);
      }} />}
      {shown?.kind === 'done' && (
        <MessageBox kind="info" title={w('okTitle')} heading={w('okHead', { n: shown.x.full_name })} onClose={close} width={500}
          buttons={[
            { label: w('openEngineer'), onClick: () => { close(); open(`/engineers/${shown.x.engineer_id}`); }, primary: true, focus: true, disabled: !can('engineers.view') },
            ...(can('engineers.cards') ? [{ label: w('card'), onClick: () => { close(); openCard([shown.x.engineer_id]); } }] : []),
            { label: w('close'), onClick: close },
          ]}><p>{w('okBody', { k: shown.x.keu_id })}</p></MessageBox>
      )}
    </>
  );
}

function Preview({ r, mayDo, mayEdit, onPrint, onComplete, onEdit, onReopen, onEngineer }: {
  r: RegistrationRow; mayDo: boolean; mayEdit: boolean; onPrint: () => void; onComplete: () => void; onEdit: () => void; onReopen: () => void; onEngineer?: () => void;
}) {
  const w = useRgText();
  const lookups = useLookups();
  const wide = { gridColumn: 'span 2' };
  const step = r.status === 'registered' ? 4 : r.printed_at ? 2 : 1;
  const steps: [RgKey, string][] = [
    ['sEntered', [ymd(r.created_at), r.created_by_name].filter(Boolean).join(' · ')], ['sPrinted', [ymd(r.printed_at), r.printed_by_name].filter(Boolean).join(' · ')],
    ['sApproved', r.keu_id ? `KEU ${r.keu_id}` : ''], ['sMember', [ymd(r.registered_at), r.registered_by_name].filter(Boolean).join(' · ')],
  ];
  const facts: [RgKey, ReactNode][] = [['field', lookups.label('fields', r.field_id)], ['phone', <bdi dir="ltr">{r.phone}</bdi>], ['branch', lookups.label('branches', r.branch_id)], ['receipt', r.receipt_no && <bdi dir="ltr">{r.receipt_no}</bdi>]];
  const reprint = r.needs_reprint && isOpen(r);
  const hint: RgKey = r.status === 'new' ? 'hintNew' : r.status === 'registered' ? 'hintDone' : mayDo ? 'hintWait' : 'hintDesk';
  return (
    <>
      <div className="rg-head">
        {r.photo_url ?? r.photo_thumb_url ? <img src={(r.photo_url ?? r.photo_thumb_url)!} alt="" /> : <Avatar name={r.first_name} size={66} />}
        <b>{r.full_name}</b>
        <div className="row" style={{ gap: 8 }}><span className="ltr muted">{r.form_no}</span><Chip tone={TONE[r.status]}>{w(KEY[r.status])}</Chip></div>
      </div>
      <dl className="pr-facts" style={{ padding: '12px 18px' }}>{facts.map(([k, v]) => <div key={k} style={{ display: 'contents' }}><dt>{w(k)}</dt><dd>{v || '—'}</dd></div>)}</dl>
      <ol className="rg-steps">{steps.map(([k, s], i) => (
        <li key={k} className={i < step ? 'done' : i === step && r.status !== 'rejected' ? 'now' : ''}><i>{i < step ? <Icon name="check" size={12} /> : i + 1}</i><div><b>{w(k)}</b>{s && <span className="muted small"><bdi>{s}</bdi></span>}</div></li>
      ))}</ol>
      {r.status === 'rejected'
        ? <div className="pr-answer"><span>{w('rejWhy')}{r.rejected_by_name && <> · {r.rejected_by_name}</>} · <bdi dir="ltr">{ymd(r.rejected_at)}</bdi></span>{r.reject_reason}</div>
        : <div className="pr-hint"><Icon name={reprint ? 'alert' : 'info'} size={14} /><span>{w(reprint ? 'hintReprint' : hint)}</span></div>}
      <div className="pr-actions">
        {r.status === 'waiting' && mayDo && <Button variant="primary" icon="check" style={wide} onClick={onComplete}>{w('completeLong')}</Button>}
        {r.status === 'new' && <Button variant="primary" icon="print" style={wide} onClick={onPrint}>{w('print')}</Button>}
        {r.status === 'registered' && onEngineer && <Button variant="primary" icon="user" style={wide} onClick={onEngineer}>{w('openEngineer')}</Button>}
        {r.status === 'rejected' && mayDo && <Button variant="primary" icon="refresh" style={wide} onClick={onReopen}>{w('reopen')}</Button>}
        {isOpen(r) && mayEdit && <Button icon="edit" onClick={onEdit}>{w('edit')}</Button>}
        {r.status !== 'new' && <Button icon="print" onClick={onPrint}>{w('print')}</Button>}
      </div>
    </>
  );
}
