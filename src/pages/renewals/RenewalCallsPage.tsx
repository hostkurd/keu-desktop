import { useMemo, useState, type ReactNode } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { api, ApiError, type Single } from '../../lib/api';
import { useAuth } from '../../lib/auth';
import { copyText } from '../../lib/clipboard';
import { useI18n } from '../../lib/i18n';
import { useLookups } from '../../lib/lookups';
import { useDocument, useShortcut, keys } from '../../shell/docs';
import { Ribbon, RibbonButton, RibbonColumn, RibbonGroup, RibbonSmall } from '../../shell/ribbon';
import { StatusText } from '../../shell/StatusText';
import { Button, Chip, DateField, SelectField, TextArea } from '../../ui/controls';
import { useGrid, type Column } from '../../ui/DataTable';
import { useGridExport } from '../../ui/gridExport';
import { ExportRibbonGroup, ListFrame } from '../../ui/ListFrame';
import { Highlight } from '../../ui/Highlight';
import { Icon, type IconName } from '../../ui/Icon';
import { LookupPicker } from '../../ui/LookupPicker';
import { NavItem, Pane, PaneTitle } from '../../ui/layout';
import { Dialog, Menu, useMenu, useToast } from '../../ui/popups';
import { SearchBox } from '../../ui/controls';
import { useBureauDialog } from '../bureaus/BureauDialog';
import { usePayments } from '../payments/PaymentDialog';
import { phoneText, RESULTS, useRcText, type CallResult } from './text';

type Call = { id: number; year: number; result: CallResult; note: string | null; next_on: string | null; called_at: string; called_by_name: string | null };
export type CallRow = {
  id: number; keu_id: number; name: string; owner: string | null; owner_keu_id: number | null; owner_phone: string | null; phone: string | null;
  branch_id: number | null; type_id: number | null; status: 'unpaid' | 'partly_paid'; currency: string;
  due: string | null; paid: string; left: string | null; calls: number; last_call: Call | null;
};
type View = 'all' | 'today' | 'never' | 'promised' | 'no_answer' | 'partly';

const THIS_YEAR = new Date().getFullYear();
const today = () => new Date().toISOString().slice(0, 10);
const plusDays = (n: number) => { const d = new Date(); d.setDate(d.getDate() + n); return d.toISOString().slice(0, 10); };
const isDue = (r: CallRow) => !r.last_call || (r.last_call.next_on !== null && r.last_call.next_on <= today());
const RESULT_TONE: Record<CallResult, 'ok' | 'warn' | 'bad' | 'info' | 'mute'> = { promised: 'ok', answered: 'info', no_answer: 'warn', wrong_number: 'bad', refused: 'bad', closed: 'mute' };
const RESULT_ICON: Record<CallResult, IconName> = { promised: 'check', answered: 'phone', no_answer: 'clock', wrong_number: 'x', refused: 'alert', closed: 'building' };
const plain = (s: string) => s.replace(/[ەه]/g, 'ه').replace(/\s+/g, ' ').trim().toLowerCase();

/**
 * Renewal call list (0.4.0 round C): the bureaus that have not renewed this
 * year (or paid only part), with the owner's and the bureau's phone, so staff
 * can phone them one by one and note each call and when to call again.
 */
export function RenewalCallsPage() {
  const { t, number, lang } = useI18n();
  const r = useRcText();
  const { can } = useAuth();
  const lookups = useLookups();
  const toast = useToast();
  const menu = useMenu();
  const queryClient = useQueryClient();
  const openBureau = useBureauDialog();
  const payments = usePayments();
  useDocument(r('rcTab'), 'phone');

  const [year, setYear] = useState(String(THIS_YEAR));
  const [view, setView] = useState<View>('today');
  const [branch, setBranch] = useState('');
  const [q, setQ] = useState('');
  const [selected, setSelected] = useState<number | null>(null);
  const [calling, setCalling] = useState<CallRow | null>(null);

  const list = useQuery({
    queryKey: ['renewal-calls', year],
    queryFn: () => api.get<Single<CallRow[]>>('/bureau-renewals/calls', { year }).then((x) => x.data),
  });
  const all = list.data ?? [];
  const inView = (row: CallRow, v: View) => {
    switch (v) {
      case 'today': return isDue(row);
      case 'never': return row.calls === 0;
      case 'promised': return row.last_call?.result === 'promised';
      case 'no_answer': return row.last_call?.result === 'no_answer';
      case 'partly': return row.status === 'partly_paid';
      default: return true;
    }
  };
  const rows = useMemo(() => {
    const words = plain(q).split(' ').filter(Boolean);
    const digits = q.replace(/\D/g, '');
    return all.filter((x) => inView(x, view) && (!branch || String(x.branch_id) === branch)
      && (words.every((w) => plain(`${x.keu_id} ${x.name} ${x.owner ?? ''}`).includes(w))
        || (digits.length >= 4 && `${x.owner_phone ?? ''} ${x.phone ?? ''}`.replace(/\D/g, '').includes(digits.replace(/^0/, '')))));
  }, [all, view, branch, q]); // eslint-disable-line react-hooks/exhaustive-deps
  const chosen = rows.find((x) => x.id === selected) ?? rows[0] ?? null;
  const count = (v: View) => all.filter((x) => inView(x, v)).length;

  const money = (v: string | null, c: string) => (v === null ? '—' : `${number(Number(v))} ${c}`);
  const stateText = (x: CallRow) => (x.status === 'partly_paid' ? r('rcPartly') : r('rcNotRenewed'));
  const columns: Column<CallRow>[] = [
    { key: 'keu', label: t('keuId'), width: '7%', ltr: true, bold: true, text: (x) => x.keu_id, render: (x) => <Highlight text={String(x.keu_id)} q={q} /> },
    { key: 'name', label: r('rcBureau'), width: '15%', text: (x) => x.name, render: (x) => <Highlight text={x.name} q={q} /> },
    { key: 'owner', label: r('rcOwner'), width: '16%', text: (x) => x.owner ?? '', render: (x) => <Highlight text={x.owner ?? ''} q={q} /> },
    // One phone to call: the owner's, else the bureau's (both stay as hidden columns and in the side pane).
    { key: 'phone', label: r('rcPhone'), width: '13%', ltr: true, groupable: false, text: (x) => phoneText(x.owner_phone) || phoneText(x.phone), render: (x) => phoneText(x.owner_phone) || (x.phone ? <span className="muted" title={r('rcBureauPhone')}>{phoneText(x.phone)}</span> : <span className="muted">—</span>) },
    { key: 'ophone', label: r('rcOwnerPhone'), width: '11%', ltr: true, hidden: true, groupable: false, text: (x) => phoneText(x.owner_phone), render: (x) => phoneText(x.owner_phone) || <span className="muted">—</span> },
    { key: 'bphone', label: r('rcBureauPhone'), width: '11%', ltr: true, hidden: true, groupable: false, text: (x) => phoneText(x.phone), render: (x) => phoneText(x.phone) || <span className="muted">—</span> },
    { key: 'branch', label: r('rcBranch'), width: '8%', hidden: true, text: (x) => lookups.label('branches', x.branch_id), render: (x) => lookups.label('branches', x.branch_id) },
    { key: 'state', label: r('rcState'), width: '13%', text: stateText, render: (x) => <Chip tone={x.status === 'partly_paid' ? 'warn' : 'bad'}>{stateText(x)}</Chip> },
    { key: 'left', label: r('rcLeft'), width: '12%', ltr: true, groupable: false, text: (x) => (x.left === null ? '' : Number(x.left)), sum: (x) => (x.currency === 'IQD' && x.left ? Number(x.left) : 0), render: (x) => money(x.left, x.currency) },
    { key: 'last', label: r('rcLastCall'), width: '15%', text: (x) => (x.last_call ? `${r(x.last_call.result)} · ${x.last_call.called_at.slice(0, 10)}` : ''), render: (x) => (x.last_call
      ? <span title={`${x.last_call.called_at.slice(0, 16).replace(/-/g, '/')} · ${x.calls}×`}><Chip tone={RESULT_TONE[x.last_call.result]}>{r(x.last_call.result)}</Chip></span>
      : <span className="muted">—</span>) },
    { key: 'next', label: r('rcNextCall'), width: '9%', ltr: true, text: (x) => x.last_call?.next_on ?? '', render: (x) => {
      const n = x.last_call?.next_on;
      if (!n) return <span className="muted">—</span>;
      const d = n.slice(5).replace('-', '/');
      return n < today() ? <b className="c-red" title={r('rcOverdue')}>{d}</b> : n === today() ? <b className="c-amber" title={n}>{d}</b> : <span title={n}>{d}</span>;
    } },
    { key: 'note', label: r('rcNote'), width: '14%', hidden: true, text: (x) => x.last_call?.note ?? '', render: (x) => x.last_call?.note ?? '' },
  ];
  const grid = useGrid('renewal-calls-v2', columns);
  const exporter = useGridExport<CallRow>();
  const source = () => ({
    title: `${r('rcTitle')} · ${year}`,
    fileName: lang === 'en' ? `renewal-calls-${year}` : `پەیوەندی-تازەکردنەوە-${year}`,
    subtitle: [viewLabel[view], branch && lookups.label('branches', Number(branch)), q].filter(Boolean).join(' · '),
    grid, total: rows.length, rows: async () => rows,
  });

  const copyPhone = async (x: CallRow) => {
    const p = phoneText(x.owner_phone) || phoneText(x.phone);
    if (!p) return toast(r('rcPhonesMissing'), 'bad');
    await copyText(p.replace(/\s/g, ''));
    toast(`${r('rcCopied')}: ${p}`);
  };
  const renew = (x: CallRow) => payments.newPayment({ bureau: { id: x.id, keu_id: x.keu_id, name: x.name }, renewalYear: Number(year) });
  const mayCall = can('bureaus.calls');
  const mayPay = can('payments.bureaus.create');

  const rowMenu = (x: CallRow, mx: number, my: number) => menu.open({
    x: mx, y: my, head: `${x.keu_id} · ${x.name}`,
    items: [
      { label: r('rcRecord'), icon: 'phone', shortcut: 'Enter', disabled: !mayCall, onSelect: () => setCalling(x) },
      { label: r('rcCopyPhone'), icon: 'copy', shortcut: 'Ctrl+C', onSelect: () => void copyPhone(x) },
      { separator: true },
      { label: r('rcRenew'), icon: 'money', tone: 'green', shortcut: 'Ctrl+M', disabled: !mayPay, onSelect: () => renew(x) },
      { label: r('rcBureau'), icon: 'building', shortcut: 'Alt+Enter', onSelect: () => openBureau(x.id) },
    ],
  });

  useShortcut(keys.plain('F5'), () => void list.refetch());
  useShortcut(keys.plain('Enter'), () => chosen && mayCall && setCalling(chosen), !!chosen && !calling);
  useShortcut(keys.ctrl('m'), () => chosen && mayPay && renew(chosen), !!chosen);
  useShortcut((e) => e.altKey && e.key === 'Enter', () => chosen && openBureau(chosen.id), !!chosen);
  useShortcut(keys.ctrl('c'), () => chosen && void copyPhone(chosen), !!chosen && !window.getSelection()?.toString());

  const viewLabel: Record<View, string> = { all: r('rcAll'), today: r('rcToday'), never: r('rcNotCalled'), promised: r('rcPromised'), no_answer: r('rcNoAnswer'), partly: r('rcPartly') };
  const views: [View, IconName][] = [['today', 'phone'], ['never', 'alert'], ['promised', 'check'], ['no_answer', 'clock'], ['partly', 'money'], ['all', 'list']];
  const years = Array.from({ length: 6 }, (_, i) => String(THIS_YEAR + 1 - i));

  return (
    <>
      <Ribbon>
        <RibbonGroup label={r('rcRecordShort')}>
          <RibbonButton changes icon="phone" tone="green" label={r('rcRecordShort')} onClick={() => chosen && setCalling(chosen)} disabled={!chosen || !mayCall} shortcut="Enter" />
          <RibbonButton icon="money" tone="green" label={r('rcRenew')} onClick={() => chosen && renew(chosen)} disabled={!chosen || !mayPay} shortcut="Ctrl+M" />
          <RibbonColumn>
            <RibbonSmall icon="copy" label={r('rcCopyPhone')} onClick={() => chosen && void copyPhone(chosen)} disabled={!chosen} />
            <RibbonSmall icon="building" label={r('rcBureau')} onClick={() => chosen && openBureau(chosen.id)} disabled={!chosen} />
          </RibbonColumn>
        </RibbonGroup>
        <RibbonGroup label={t('data')}>
          <RibbonButton icon="refresh" label={t('rbRefresh')} onClick={() => void list.refetch()} shortcut="F5" />
        </RibbonGroup>
        <ExportRibbonGroup exporter={exporter} source={source} total={rows.length} />
      </Ribbon>
      <StatusText>{r('rcCount', { n: number(rows.length) })} · {r('rcDueCount', { n: number(count('today')) })}</StatusText>

      <Pane width={236}>
        <PaneTitle>{r('rcViews')}</PaneTitle>
        <div style={{ padding: '0 6px' }} className="col">
          {views.map(([v, icon]) => <NavItem key={v} icon={icon} label={viewLabel[v]} count={number(count(v))} active={view === v} onClick={() => setView(v)} />)}
        </div>
        <PaneTitle>{t('filters')}</PaneTitle>
        <div className="col" style={{ padding: '0 12px 12px', gap: 10 }}>
          <SelectField label={r('rcYear')} value={year} onValue={setYear} options={years.map((y) => ({ value: y, label: y }))} />
          <LookupPicker label={r('rcBranch')} type="branches" value={branch} onValue={setBranch} emptyLabel={t('all')} />
        </div>
        <div className="rc-sms muted small"><Icon name="info" size={13} /> {r('rcSmsHint')}</div>
      </Pane>

      <ListFrame
        search={<SearchBox value={q} onValue={setQ} placeholder={`${r('rcSearch')}  (Ctrl+F)`} width={380} />}
        fetching={list.isFetching}
        total={rows.length}
        exporter={exporter}
        source={source}
        grid={grid}
        pager={{ page: 1, lastPage: 1, perPage: Math.max(rows.length, 1), onPage: () => {} }}
        table={{
          label: r('rcTitle'), rows, rowKey: (x) => x.id, selected: chosen?.id ?? null, onSelect: (x) => setSelected(x.id),
          onOpen: (x) => mayCall && setCalling(x), onContextMenu: rowMenu, loading: list.isLoading, empty: t('noResults'),
        }}
      />

      <Pane width={310} side="end">
        {chosen ? <Preview row={chosen} year={Number(year)} onCall={() => setCalling(chosen)} onRenew={() => renew(chosen)} onCopy={() => void copyPhone(chosen)} mayCall={mayCall} mayPay={mayPay} /> : <div className="empty">{t('selectARow')}</div>}
      </Pane>

      <Menu state={menu.state} onClose={menu.close} />
      {calling && (
        <CallDialog row={calling} year={Number(year)} onClose={() => setCalling(null)}
          onSaved={() => { void queryClient.invalidateQueries({ queryKey: ['renewal-calls'] }); void queryClient.invalidateQueries({ queryKey: ['bureau-calls', calling.id] }); }} />
      )}
    </>
  );
}

function Preview({ row, year, onCall, onRenew, onCopy, mayCall, mayPay }: { row: CallRow; year: number; onCall: () => void; onRenew: () => void; onCopy: () => void; mayCall: boolean; mayPay: boolean }) {
  const { number } = useI18n();
  const r = useRcText();
  const history = useQuery({
    queryKey: ['bureau-calls', row.id, year],
    queryFn: () => api.get<Single<Call[]>>(`/bureaus/${row.id}/calls`, { year }).then((x) => x.data),
    enabled: row.calls > 0,
  });
  const facts: [string, ReactNode][] = [
    [r('rcOwner'), row.owner],
    [r('rcOwnerPhone'), row.owner_phone && <a className="ltr rc-phone" href={`tel:${phoneText(row.owner_phone).replace(/\s/g, '')}`}>{phoneText(row.owner_phone)}</a>],
    [r('rcBureauPhone'), row.phone && <a className="ltr rc-phone" href={`tel:${phoneText(row.phone).replace(/\s/g, '')}`}>{phoneText(row.phone)}</a>],
    [r('rcLeft'), <b className="ltr">{row.left === null ? '—' : `${number(Number(row.left))} ${row.currency}`}</b>],
  ];
  return (
    <div className="col" style={{ minHeight: 0, flex: 1 }}>
      <div className="col" style={{ padding: '16px 18px 12px', gap: 6, borderBottom: '1px solid var(--line-2)' }}>
        <span className="muted small ltr" style={{ textAlign: 'start' }}>#{row.keu_id}</span>
        <b style={{ fontSize: 15 }}>{row.name}</b>
        <span><Chip tone={row.status === 'partly_paid' ? 'warn' : 'bad'}>{row.status === 'partly_paid' ? r('rcPartly') : r('rcNotRenewed')} {year}</Chip></span>
      </div>
      <dl className="rc-facts">
        {facts.map(([k, v]) => <div key={k} style={{ display: 'contents' }}><dt className="muted">{k}</dt><dd>{v || <span className="muted">—</span>}</dd></div>)}
      </dl>
      <div style={{ padding: '0 18px 12px', display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
        <Button variant="primary" icon="phone" onClick={onCall} disabled={!mayCall}>{r('rcRecordShort')}</Button>
        <Button icon="money" onClick={onRenew} disabled={!mayPay}>{r('rcRenew')}</Button>
        <Button icon="copy" onClick={onCopy} style={{ gridColumn: 'span 2' }}>{r('rcCopyPhone')}</Button>
      </div>
      <div className="pane-title"><span className="grow">{r('rcHistory')}</span><span className="muted small">{number(row.calls)}</span></div>
      <div className="rc-history">
        {row.calls === 0 && <div className="muted small" style={{ padding: '4px 18px' }}>{r('rcNoCalls')}</div>}
        {(history.data ?? []).map((c) => (
          <div key={c.id} className="rc-call">
            <span className={`rc-dot ${RESULT_TONE[c.result]}`}><Icon name={RESULT_ICON[c.result]} size={12} /></span>
            <div className="col" style={{ gap: 2, minWidth: 0 }}>
              <span className="row" style={{ gap: 6 }}><b>{r(c.result)}</b><span className="muted small ltr">{c.called_at.slice(0, 16).replace(/-/g, '/')}</span></span>
              {c.note && <span className="small">{c.note}</span>}
              <span className="muted small">{c.called_by_name}{c.next_on ? ` · ${r('rcNextCall')}: ${c.next_on.replace(/-/g, '/')}` : ''}</span>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

/** Note one phone call: the result, a note and when to call again. */
function CallDialog({ row, year, onClose, onSaved }: { row: CallRow; year: number; onClose: () => void; onSaved: () => void }) {
  const { t } = useI18n();
  const r = useRcText();
  const toast = useToast();
  const [result, setResult] = useState<CallResult | null>(null);
  const [note, setNote] = useState('');
  const [next, setNext] = useState('');
  const [busy, setBusy] = useState(false);
  // A sensible next call for each result; staff can change it.
  const pick = (x: CallResult) => {
    setResult(x);
    setNext(x === 'promised' ? plusDays(7) : x === 'no_answer' || x === 'answered' ? plusDays(1) : '');
  };
  const save = async () => {
    if (!result) return;
    setBusy(true);
    try {
      await api.post(`/bureaus/${row.id}/calls`, { year, result, note: note.trim() || null, next_on: next || null });
      toast(r('rcSaved'));
      onSaved();
      onClose();
    } catch (e) { toast(e instanceof ApiError ? e.message : t('error'), 'bad'); } finally { setBusy(false); }
  };
  const phones = [row.owner_phone, row.phone].map(phoneText).filter(Boolean);
  return (
    <Dialog icon="phone" title={r('rcDialogTitle')} subtitle={`${row.keu_id} · ${row.name}`} width={560} closeOnOverlay={false} onClose={onClose}
      footer={<><span className="grow" /><Button onClick={onClose}>{t('cancel')}</Button><Button variant="primary" icon="check" busy={busy} disabled={!result} onClick={() => void save()}>{t('save')}</Button></>}>
      <div className="col" style={{ gap: 14 }}>
        <div className="rc-who">
          <Icon name="user" size={16} /><b>{row.owner || '—'}</b>
          <span className="grow" />
          {phones.length ? phones.map((p) => <span key={p} className="ltr rc-phone">{p}</span>) : <span className="muted">{r('rcPhonesMissing')}</span>}
        </div>
        <div>
          <div className="lbl">{r('rcResult')}</div>
          <div className="rc-results">
            {RESULTS.map((x) => (
              <button key={x} type="button" className={`rc-result ${RESULT_TONE[x]} ${result === x ? 'on' : ''}`} onClick={() => pick(x)}>
                <Icon name={RESULT_ICON[x]} size={16} /><span>{r(x)}</span>
              </button>
            ))}
          </div>
        </div>
        <TextArea label={r('rcNote')} value={note} onValue={setNote} rows={2} placeholder={r('rcNotePlaceholder')} maxLength={500} />
        <div>
          <div className="lbl">{r('rcWhenAgain')}</div>
          <div className="row" style={{ gap: 6, flexWrap: 'wrap', alignItems: 'flex-end' }}>
            {([[r('rcTomorrow'), plusDays(1)], [r('rcIn3'), plusDays(3)], [r('rcInWeek'), plusDays(7)], [r('rcNever'), '']] as [string, string][]).map(([label, v]) => (
              <button key={label} type="button" className={`rc-when ${next === v ? 'on' : ''}`} onClick={() => setNext(v)}>{label}</button>
            ))}
            <div style={{ width: 170 }}><DateField label="" value={next} onValue={setNext} /></div>
          </div>
        </div>
      </div>
    </Dialog>
  );
}

