import { LoadFailed } from '../../ui/connection';
import { createContext, useCallback, useContext, useMemo, useState, type ReactNode } from 'react';
import { keepPreviousData, useQuery, useQueryClient } from '@tanstack/react-query';
import { ApiError, api, type Single } from '../../lib/api';
import { useAuth } from '../../lib/auth';
import { saveCsv } from '../../lib/csv';
import { fieldError } from '../../lib/errors';
import { useI18n } from '../../lib/i18n';
import { useLookups } from '../../lib/lookups';
import type { EngineerRef, Payment } from '../../lib/types';
import { Button, Checkbox, Chip, DateField, Empty, SelectField, Spinner, TextField } from '../../ui/controls';
import { DataTable, type Column } from '../../ui/DataTable';
import { Icon } from '../../ui/Icon';
import { Pager } from '../../ui/layout';
import { Dialog, Menu, useMenu, useToast } from '../../ui/popups';
import { formatAmount } from '../payments/amount';
import { usePayments } from '../payments/PaymentDialog';
import { today, useMoney } from '../payments/common';
import { useEngineerFees, type EngineerFeesData, type FeeYear } from './feesApi';

/**
 * Engineer yearly fees: one price per rank, counted from a start year, due on
 * 1 January, no installments. A promotion takes the full yearly fee of the new
 * rank as a promotion fee and is refused while years are unpaid.
 */

type Prices = { start_year: number; this_year: number; ranks: { id: number; name_ku: string; name_en: string | null; is_active: boolean; yearly_fee: string | null }[] };
type Owing = { id: number; keu_id: number; full_name: string; rank_id: number | null; branch_id: number | null; unpaid_years: number[]; owed: string; missing_fee: boolean };
type Who = { id: number; ref: EngineerRef };


/* ---- Opening the dialogs from anywhere ---------------------------------- */

type Fees = { prices: () => void; engineer: (e: Who) => void; promote: (e: Who) => void; owing: () => void };
const FeesContext = createContext<Fees>({ prices: () => {}, engineer: () => {}, promote: () => {}, owing: () => {} });

export function useFees() {
  return useContext(FeesContext);
}

type Open = { kind: 'prices' } | { kind: 'engineer'; who: Who } | { kind: 'promote'; who: Who } | { kind: 'owing' };

export function FeesProvider({ children }: { children: ReactNode }) {
  const [stack, setStack] = useState<Open[]>([]);
  const push = useCallback((o: Open) => setStack((s) => [...s, o]), []);
  const value = useMemo<Fees>(() => ({
    prices: () => push({ kind: 'prices' }),
    engineer: (who) => push({ kind: 'engineer', who }),
    promote: (who) => push({ kind: 'promote', who }),
    owing: () => push({ kind: 'owing' }),
  }), [push]);
  const close = (i: number) => setStack((s) => s.filter((_, j) => j !== i));
  return (
    <FeesContext.Provider value={value}>
      {children}
      {stack.map((o, i) => {
        const onClose = () => close(i);
        if (o.kind === 'prices') return <PricesDialog key={i} onClose={onClose} />;
        if (o.kind === 'engineer') return <EngineerFeesDialog key={i} who={o.who} onClose={onClose} />;
        if (o.kind === 'promote') return <PromoteDialog key={i} who={o.who} onClose={onClose} />;
        return <OwingDialog key={i} onClose={onClose} />;
      })}
    </FeesContext.Provider>
  );
}

const errorsOf = (err: unknown, t: ReturnType<typeof useI18n>['t']) => {
  if (!(err instanceof ApiError) || err.status !== 422) return null;
  const found: Record<string, string> = {};
  for (const key of Object.keys(err.errors)) found[key] = fieldError(err.field(key) ?? '', t);
  return found;
};

/* ---- Prices: one yearly fee per rank, and the start year ------------------ */

function PricesDialog({ onClose }: { onClose: () => void }) {
  const { t, name } = useI18n();
  const { can } = useAuth();
  const toast = useToast();
  const queryClient = useQueryClient();
  const manage = can('engineers.prices');
  const data = useQuery({ queryKey: ['engineer-fee-prices'], queryFn: () => api.get<Single<Prices>>('/engineer-fees').then((r) => r.data) });
  const [start, setStart] = useState<string | null>(null);
  const [fees, setFees] = useState<Record<number, string>>({});
  const [busy, setBusy] = useState(false);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const p = data.data;
  const startValue = start ?? String(p?.start_year ?? '');
  const feeOf = (r: Prices['ranks'][number]) => fees[r.id] ?? (r.yearly_fee ? formatAmount(String(Number(r.yearly_fee))) : '');
  // From next year back to 2000: the client also records older payments (Khalat, 2026-12-20).
  const years = p ? Array.from({ length: p.this_year + 2 - 2000 }, (_, i) => p.this_year + 1 - i) : [];

  const save = async () => {
    if (!p) return;
    setBusy(true);
    try {
      await api.put('/engineer-fees', {
        start_year: Number(startValue),
        ranks: p.ranks.map((r) => ({ id: r.id, yearly_fee: feeOf(r).replace(/,/g, '') || null })),
      });
      await queryClient.invalidateQueries();
      toast(t('saved'));
      onClose();
    } catch (err) {
      const found = errorsOf(err, t);
      if (found) setErrors(found);
      else toast(err instanceof ApiError ? err.message : t('error'), 'bad');
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog title={t('feePricesTitle')} subtitle={t('feePricesHint')} icon="money" iconTone="green" width={600} closeOnOverlay={false} onClose={onClose}
      onKeyDown={(e) => { if (e.key === 'Enter' && e.ctrlKey && manage) void save(); }}
      footer={<>
        {!manage && <Chip tone="info">{t('readOnly')}</Chip>}
        <span className="grow" />
        <Button onClick={onClose}>{manage ? t('cancel') : t('close')}</Button>
        {manage && <Button variant="primary" icon="check" busy={busy} disabled={!p} onClick={() => void save()}>{t('save')}</Button>}
      </>}>
      {!p ? <Spinner /> : (
        <div className="col" style={{ gap: 14 }}>
          <div style={{ width: 220 }}>
            <SelectField label={t('feeStartYear')} value={startValue} onValue={setStart} disabled={!manage} error={errors.start_year}
              options={years.map((y) => ({ value: String(y), label: String(y) }))} />
            <div className="muted small" style={{ marginTop: 4 }}>{t('feeStartHint')}</div>
          </div>
          <div style={{ border: '1px solid var(--line-2)', borderRadius: 8, overflow: 'hidden' }}>
            <table className="grid fixed">
              <thead><tr><th style={{ width: '55%' }}>{t('rank')}</th><th style={{ width: '45%' }}>{t('feeYearly')}</th></tr></thead>
              <tbody>
                {p.ranks.filter((r) => r.is_active || r.yearly_fee).map((r, i) => (
                  <tr key={r.id}>
                    <td><b>{name(r)}</b></td>
                    <td style={{ padding: '5px 8px' }}>
                      <span className="row" style={{ gap: 6 }}>
                        <input className={`input amount-input ${errors[`ranks.${i}.yearly_fee`] ? 'invalid' : ''}`} dir="ltr" inputMode="decimal" disabled={!manage}
                          value={feeOf(r)} placeholder="—" onChange={(e) => setFees({ ...fees, [r.id]: formatAmount(e.target.value) })} />
                        <span className="muted small">IQD</span>
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="pay-box" style={{ flexDirection: 'column', gap: 6 }}>
            <span className="row" style={{ gap: 6 }}><Icon name="calendar" size={14} />{t('feeDueNote')}</span>
            <span className="row" style={{ gap: 6 }}><Icon name="promote" size={14} />{t('feePromoNote')}</span>
            <span className="row" style={{ gap: 6 }}><Icon name="money" size={14} />{t('feePriceNote')}</span>
          </div>
        </div>
      )}
    </Dialog>
  );
}

/* ---- One engineer's years ------------------------------------------------- */

function StateChip({ y }: { y: FeeYear }) {
  const { t } = useI18n();
  if (y.state === 'paid') return <Chip tone="ok">{t('feePaid')}</Chip>;
  if (y.state === 'old') return <Chip tone="ok">{t('feeOld')}</Chip>;
  if (y.state === 'exempt') return <Chip tone="mute" title={y.note ?? undefined}>{t('feeExempt')}</Chip>;
  if (y.state === 'unrecorded') return <Chip tone="mute" title={t('feeUnrecordedHint')}>{t('feeUnrecorded')}</Chip>;
  if (y.state === 'unpaid') return <Chip tone="bad">{t('feeUnpaid')}</Chip>;
  if (y.state === 'part') return <Chip tone="warn">{t('feePart')}</Chip>;
  if (y.state === 'joined') return <Chip tone="ok" title={t('feeJoinedHint')}>{t('feeJoinYear')}</Chip>;
  if (y.state === 'upcoming') return <Chip tone="mute">{t('feeUpcoming')}</Chip>;
  return <Chip tone="mute">{t('feeNotMember')}</Chip>;
}

function EngineerFeesDialog({ who, onClose }: { who: Who; onClose: () => void }) {
  const { t, number } = useI18n();
  const { can } = useAuth();
  const lookups = useLookups();
  const money = useMoney();
  const menu = useMenu();
  const toast = useToast();
  const queryClient = useQueryClient();
  const payments = usePayments();
  const fees = useFees();
  const data = useEngineerFees(who.id);
  const [marking, setMarking] = useState(false);
  const d = data.data;
  const rank = (id: number | null) => (id ? lookups.label('engineer-ranks', id) : '—');
  const canPay = can('payments.engineers.create');

  const unmark = async (year: number) => {
    try {
      await api.delete(`/engineers/${who.id}/fees/old/${year}`);
      await queryClient.invalidateQueries({ queryKey: ['engineer', who.id] });
      toast(t('saved'));
    } catch (err) {
      toast(err instanceof ApiError ? err.message : t('error'), 'bad');
    }
  };

  const columns: Column<FeeYear>[] = [
    { key: 'year', label: t('feeYear'), width: '13%', bold: true, render: (y) => y.year },
    { key: 'rank', label: t('feeRankOn'), width: '20%', render: (y) => rank(y.rank_id) },
    { key: 'fee', label: t('feeFee'), width: '17%', render: (y) => (y.fee ? <b className="ltr">{money(y.fee, 'IQD')}</b> : <span className="c-red">{t('feeNoPrice')}</span>) },
    { key: 'state', label: t('status'), width: '50%', render: (y) => (
      <span className="row" style={{ gap: 8 }}>
        <StateChip y={y} />
        {y.state === 'part' && <span className="small" title={y.payment ? `${t('payColReceipt')} ${y.payment.receipt_no ?? '—'} · ${y.payment.paid_on}` : undefined}><span className="c-green ltr">{money(y.paid ?? '0', 'IQD')}</span> · {t('feeLeft')} <b className="c-red ltr">{money(y.left ?? '0', 'IQD')}</b></span>}
        {y.payment && y.state !== 'part' && <span className="muted small">{t('payColReceipt')} <span className="ltr">{y.payment.receipt_no ?? '—'}</span> · <span className="ltr">{y.payment.paid_on}</span>{(y.payment.payments ?? 1) > 1 ? ` · ×${number(y.payment.payments ?? 1)}` : ''}</span>}
        {y.state === 'old' && y.old_receipt_no && <span className="muted small">{t('payColReceipt')} <span className="ltr">{y.old_receipt_no}</span></span>}
      </span>
    ) },
  ];
  const stat = (label: string, value: ReactNode, color: string, sub: ReactNode) => (
    <div className="card pay-stat" style={{ flex: 1 }}>
      <span className="muted" style={{ fontSize: 12 }}>{label}</span>
      <span className="v" style={{ color }}>{value}</span>
      <span className="muted" style={{ fontSize: 11.5 }}>{sub}</span>
    </div>
  );

  return (
    <Dialog title={`${t('feeTitle')} · ${who.ref.full_name}`} subtitle={`KEU ${who.ref.keu_id}`} icon="calendar" width={960} onClose={onClose}
      footer={<>
        <Button icon="promote" disabled={!d || !can('engineers.edit') || !canPay} onClick={() => fees.promote(who)}>{t('feePromoteDots')}</Button>
        <Button icon="check" disabled={!canPay || !d?.unpaid_years.length} onClick={() => setMarking(true)}>{t('feeMarkOldDots')}</Button>
        <span className="grow" />
        <Button onClick={onClose}>{t('close')}</Button>
        <Button variant="primary" icon="money" disabled={!canPay || !d || d.unpaid_years.length === 0}
          onClick={() => d && payments.newPayment({ engineer: who, years: d.unpaid_years })}>{t('feePayUnpaid')}</Button>
      </>}>
      {/* The window shows its whole layout at once and fills in when the numbers arrive (Khalat, 2026-12-15). */}
      {data.error && !d && <LoadFailed error={data.error} onRetry={() => void data.refetch()} onClose={onClose} />}
      <div className="row" style={{ gap: 10, marginBottom: 14 }}>
        {stat(t('feeRankNow'), d ? rank(d.rank_id) : '—', 'var(--text)', !d ? '\u00a0' : d.rank_since ? <>{t('feeSince')} <span className="ltr">{d.rank_since}</span></> : t('feeNoHistory'))}
        {stat(t('feeUnpaidYears'), d ? number(d.unpaid_years.length) : '—', !d ? 'var(--muted)' : d.unpaid_years.length ? 'var(--c-red)' : 'var(--c-green)', !d ? '\u00a0' : d.unpaid_years.length ? <span className="ltr">{d.unpaid_years.join(', ')}</span> : t('feeAllPaid'))}
        {stat(t('feeOwed'), d ? money(d.owed, 'IQD') : '—', !d ? 'var(--muted)' : Number(d.owed) > 0 ? 'var(--c-red)' : 'var(--c-green)', !d ? '\u00a0' : d.missing_fee ? <span className="c-red">{t('feeMissingPrice')}</span> : <>{t('feeCountedFrom')} <span className="ltr">{d.start_year}</span></>)}
      </div>
      <div className="row" style={{ gap: 14, alignItems: 'flex-start' }}>
        <div className="grow" style={{ minWidth: 0, display: 'flex', border: '1px solid var(--line-2)', borderRadius: 8, overflow: 'hidden', maxHeight: 330, minHeight: d ? undefined : 150 }}>
          <DataTable fixed columns={columns} rows={d?.years ?? []} rowKey={(y) => y.year} label={t('feeTitle')} dim={(y) => y.state === 'not_member'} loading={!d && !data.error}
            onContextMenu={(y, x, yy) => menu.open({ x, y: yy, head: String(y.year), items: [
              { label: t('feePayUnpaid'), icon: 'money', disabled: !canPay || !['unpaid', 'upcoming', 'part'].includes(y.state), onSelect: () => payments.newPayment({ engineer: who, years: [y.year] }) },
              { label: t('feeUnmark'), icon: 'undo', danger: true, disabled: (y.state !== 'old' && y.state !== 'exempt') || !can('payments.void'), onSelect: () => void unmark(y.year) },
            ] })} />
        </div>
        <div className="card" style={{ width: 260, flexShrink: 0, padding: '12px 14px' }}>
          <div className="row" style={{ fontWeight: 600, marginBottom: 10, gap: 6 }}><Icon name="promote" size={15} />{t('feeHistory')}</div>
          <div className="col" style={{ gap: 10, fontSize: 12.5 }}>
            {!d ? <span className="muted">—</span> : (
              <>
                {d.history.map((h) => (
                  <div key={h.id}>
                    <b>{rank(h.to_rank_id)}</b> · {t('feePromotedTo')}
                    <div className="muted small"><span className="ltr">{h.changed_on}</span></div>
                    {h.payment && <div className="muted small">{t('feePromoFee')}: <span className="ltr">{money(h.payment.amount, 'IQD')}</span> · {t('payColReceipt')} <span className="ltr">{h.payment.receipt_no ?? '—'}</span>{h.payment.voided ? ` (${t('payVoided')})` : ''}</div>}
                  </div>
                ))}
                <div>
                  <b>{rank(d.history.length ? d.history[d.history.length - 1].from_rank_id : d.rank_id)}</b> · {t('feeJoined')}
                  <div className="muted small"><span className="ltr">{d.joined_on ?? '—'}</span></div>
                </div>
              </>
            )}
          </div>
        </div>
      </div>
      <Menu state={menu.state} onClose={menu.close} />
      {marking && d && <MarkOldDialog who={who} years={d.unpaid_years} onClose={() => setMarking(false)} />}
    </Dialog>
  );
}

function MarkOldDialog({ who, years, onClose }: { who: Who; years: number[]; onClose: () => void }) {
  const { t } = useI18n();
  const toast = useToast();
  const queryClient = useQueryClient();
  const [year, setYear] = useState(String(years[0] ?? ''));
  const [receipt, setReceipt] = useState('');
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const save = async () => {
    setBusy(true);
    try {
      await api.post(`/engineers/${who.id}/fees/old`, { year: Number(year), receipt_no: receipt || null, note: note || null });
      await queryClient.invalidateQueries({ queryKey: ['engineer', who.id] });
      toast(t('saved'));
      onClose();
    } catch (err) {
      const found = errorsOf(err, t);
      if (found) setErrors(found);
      else toast(err instanceof ApiError ? err.message : t('error'), 'bad');
    } finally {
      setBusy(false);
    }
  };
  return (
    <Dialog title={t('feeMarkOld')} subtitle={t('feeMarkOldHint')} icon="receipt" width={480} closeOnOverlay={false} onClose={onClose}
      footer={<><span className="grow" /><Button onClick={onClose}>{t('cancel')}</Button><Button variant="primary" icon="check" busy={busy} disabled={!year} onClick={() => void save()}>{t('save')}</Button></>}>
      <div className="form-grid cols-2">
        <SelectField label={t('feeYear')} required value={year} onValue={setYear} error={errors.year} options={years.filter((y) => y <= new Date().getFullYear()).map((y) => ({ value: String(y), label: String(y) }))} />
        <TextField label={t('feeOldReceiptNo')} ltr value={receipt} onValue={(v) => setReceipt(v.replace(/\D/g, ''))} error={errors.receipt_no} placeholder={t('payOptional')} />
        <TextField label={t('note')} value={note} onValue={setNote} error={errors.note} placeholder={t('payOptional')} fieldClass="span-2" />
      </div>
    </Dialog>
  );
}

/* ---- Promote ------------------------------------------------------------- */

function PromoteDialog({ who, onClose }: { who: Who; onClose: () => void }) {
  const { t, name } = useI18n();
  const lookups = useLookups();
  const money = useMoney();
  const toast = useToast();
  const queryClient = useQueryClient();
  const payments = usePayments();
  const data = useEngineerFees(who.id);
  const prices = useQuery({ queryKey: ['engineer-fee-prices'], queryFn: () => api.get<Single<Prices>>('/engineer-fees').then((r) => r.data) });
  const [rankId, setRankId] = useState('');
  const [date, setDate] = useState(today());
  const [receipt, setReceipt] = useState('');
  const [handed, setHanded] = useState('');
  const [print, setPrint] = useState(() => localStorage.getItem('keu.printAfterSave') !== '0');
  const [busy, setBusy] = useState(false);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const d = data.data;
  const ranks = (prices.data?.ranks ?? []).filter((r) => r.is_active && r.id !== d?.rank_id);
  const chosen = prices.data?.ranks.find((r) => String(r.id) === rankId) ?? null;
  const blocked = !!d && d.unpaid_years.length > 0;
  const year = date.slice(0, 4);

  const save = async () => {
    const e: Record<string, string> = {};
    if (!rankId) e.rank_id = t('payRequired');
    if (!receipt) e.receipt_no = t('payRequired');
    setErrors(e);
    if (Object.keys(e).length) return;
    setBusy(true);
    try {
      const r = await api.post<Single<EngineerFeesData>>(`/engineers/${who.id}/promote`, { rank_id: Number(rankId), changed_on: date, receipt_no: receipt, paid_by_name: handed || null });
      localStorage.setItem('keu.printAfterSave', print ? '1' : '0');
      await queryClient.invalidateQueries();
      toast(t('feePromoted'));
      const paymentId = r.data.history[0]?.payment?.id;
      onClose();
      if (print && paymentId) {
        const p = await api.get<Single<Payment>>(`/payments/${paymentId}`);
        payments.receipt(p.data);
      }
    } catch (err) {
      const found = errorsOf(err, t);
      if (found) setErrors(found.receipt_no?.includes('already') ? { ...found, receipt_no: t('payDuplicate') } : found);
      else if (err instanceof ApiError && err.status === 409 && /receipt/i.test(err.message)) setErrors({ receipt_no: t('payDuplicate') });
      else toast(err instanceof ApiError ? err.message : t('error'), 'bad');
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog title={t('feePromoteTitle')} subtitle={t('feePromoteHint')} icon="promote" width={620} closeOnOverlay={false} onClose={onClose}
      onKeyDown={(e) => { if (e.key === 'Enter' && e.ctrlKey && !blocked) void save(); }}
      footer={<>
        <Checkbox label={t('payPrintAfter')} checked={print} onValue={setPrint} />
        <span className="grow" />
        <Button onClick={onClose}>{t('cancel')}</Button>
        <Button variant="primary" icon="check" busy={busy} disabled={!d || blocked} onClick={() => void save()}>{t('feePromoteSave')}</Button>
      </>}>
      {!d ? <Spinner /> : (
        <div className="form-grid cols-2">
          <TextField label={t('engineer')} value={`${who.ref.keu_id}  ${who.ref.full_name}`} disabled fieldClass="span-2" />
          <TextField label={t('feeRankNow')} value={`${d.rank_id ? lookups.label('engineer-ranks', d.rank_id) : '—'}${d.rank_since ? ` · ${t('feeSince')} ${d.rank_since}` : ''}`} disabled />
          <SelectField label={t('feeNewRank')} required value={rankId} onValue={setRankId} error={errors.rank_id} placeholder={t('choose')}
            options={ranks.map((r) => ({ value: String(r.id), label: name(r) }))} />
          <DateField label={t('feePromoteDate')} required value={date} onValue={setDate} error={errors.changed_on} />
          <div />
          <div className="span-2 pay-box" style={{ justifyContent: 'space-between' }}>
            <span className="row" style={{ gap: 6 }}><Icon name="money" size={14} />{t('feePromoFeeIs')} {year}{chosen ? ` · ${name(chosen)}` : ''}</span>
            <b className="ltr">{chosen ? (chosen.yearly_fee ? money(chosen.yearly_fee, 'IQD') : t('feeNoPrice')) : '—'}</b>
          </div>
          <TextField label={t('payReceiptNo')} required ltr inputMode="numeric" value={receipt} onValue={(v) => setReceipt(v.replace(/\D/g, ''))} error={errors.receipt_no} hint={t('payReceiptHint')} />
          <TextField label={t('payHandedBy')} value={handed} onValue={setHanded} placeholder={t('payOptional')} />
          {blocked && (
            <div className="span-2 pay-box" style={{ background: 'var(--bad-soft, #fdecec)', borderColor: '#f2b8b8', alignItems: 'center' }}>
              <span className="grow c-red col" style={{ gap: 3 }}>
                <span className="row" style={{ gap: 6 }}><Icon name="alert" size={14} />{t('feeBlocked')}</span>
                <b><span className="ltr">{d.unpaid_years.join(', ')}</span> · <span className="ltr">{money(d.owed, 'IQD')}</span></b>
              </span>
              <Button size="sm" icon="money" onClick={() => payments.newPayment({ engineer: who, years: d.unpaid_years })}>{t('feePayUnpaid')}</Button>
            </div>
          )}
        </div>
      )}
    </Dialog>
  );
}

/* ---- Engineers who owe ---------------------------------------------------- */

const PER_PAGE = 100;

function OwingDialog({ onClose }: { onClose: () => void }) {
  const { t, number } = useI18n();
  const lookups = useLookups();
  const money = useMoney();
  const toast = useToast();
  const fees = useFees();
  const [branch, setBranch] = useState('');
  const [rank, setRank] = useState('');
  const [min, setMin] = useState('1');
  const [sort, setSort] = useState('-owed');
  const [page, setPage] = useState(1);
  const [selected, setSelected] = useState<number | null>(null);
  const [exporting, setExporting] = useState(false);
  const query = { branch_id: branch || undefined, rank_id: rank || undefined, min_years: min, sort };
  const list = useQuery({
    queryKey: ['engineer-fees-owing', query, page],
    queryFn: () => api.get<{ data: Owing[]; meta: { total: number; last_page: number; owed: string; start_year: number } }>('/engineer-fees/owing', { ...query, page, per_page: PER_PAGE }),
    placeholderData: keepPreviousData,
  });
  const rows = list.data?.data ?? [];
  const meta = list.data?.meta;
  const open = (r: Owing) => fees.engineer({ id: r.id, ref: { keu_id: r.keu_id, full_name: r.full_name } });

  const exportRows = async () => {
    setExporting(true);
    try {
      const all = await api.get<{ data: Owing[] }>('/engineer-fees/owing', { ...query, page: 1, per_page: 50000 });
      const saved = await saveCsv(`engineers-owing-${today()}.csv`, t('csvFilter'), ['KEU', t('fullName'), t('rank'), t('branch'), t('feeUnpaidYears'), t('feeOwed')],
        all.data.map((r) => [r.keu_id, r.full_name, lookups.label('engineer-ranks', r.rank_id), lookups.label('branches', r.branch_id), r.unpaid_years.join(' '), Number(r.owed)]));
      if (saved) toast(t('exportSaved'));
    } catch (err) {
      toast(err instanceof ApiError ? err.message : t('error'), 'bad');
    } finally {
      setExporting(false);
    }
  };

  const columns: Column<Owing>[] = [
    { key: 'keu', label: 'KEU', width: '10%', bold: true, sort: 'keu_id', render: (r) => r.keu_id },
    { key: 'name', label: t('fullName'), width: '32%', render: (r) => r.full_name },
    { key: 'rank', label: t('rank'), width: '18%', render: (r) => lookups.label('engineer-ranks', r.rank_id) || '—' },
    { key: 'years', label: t('feeUnpaidYears'), width: '22%', sort: 'years', ltr: true, render: (r) => r.unpaid_years.join(', ') },
    { key: 'owed', label: t('feeOwed'), width: '18%', sort: 'owed', render: (r) => (r.missing_fee && Number(r.owed) === 0 ? <span className="muted">{t('feeNoPrice')}</span> : <b className="c-red ltr">{money(r.owed, 'IQD')}</b>) },
  ];

  return (
    <Dialog title={t('feeOwingTitle')} subtitle={t('feeOwingHint')} icon="users" width={1000} height={660} bare onClose={onClose}
      footer={<>
        <Button icon="excel" busy={exporting} disabled={!meta?.total} onClick={() => void exportRows()}>{t('rbExport')}</Button>
        <span className="muted small">{t('feeOwingExcludes')}</span>
        <span className="grow" />
        <Button variant="primary" onClick={onClose}>{t('close')}</Button>
      </>}>
      <div className="col fill" style={{ padding: 16, gap: 12, minWidth: 0 }}>
        <div className="row" style={{ gap: 12, alignItems: 'flex-end' }}>
          <div style={{ width: 170 }}><SelectField label={t('branch')} value={branch} onValue={(v) => { setBranch(v); setPage(1); }} placeholder={t('all')} options={lookups.list('branches').map((b) => ({ value: String(b.id), label: lookups.label('branches', b.id) }))} /></div>
          <div style={{ width: 190 }}><SelectField label={t('rank')} value={rank} onValue={(v) => { setRank(v); setPage(1); }} placeholder={t('all')} options={lookups.list('engineer-ranks').map((b) => ({ value: String(b.id), label: lookups.label('engineer-ranks', b.id) }))} /></div>
          <div style={{ width: 150 }}><SelectField label={t('feeUnpaidYears')} value={min} onValue={(v) => { setMin(v); setPage(1); }} options={[1, 2, 3, 4, 5].map((n) => ({ value: String(n), label: `${t('feeAtLeast')} ${n}` }))} /></div>
          <span className="grow" />
          {list.isFetching && <Spinner size={16} />}
          {meta && <span className="muted small">{number(meta.total)} {t('engineersWord')} · {t('feeOwedTotal')} <span className="ltr">{money(meta.owed, 'IQD')}</span></span>}
        </div>
        <div style={{ display: 'flex', flex: 1, minHeight: 0, border: '1px solid var(--line-2)', borderRadius: 8, overflow: 'hidden', flexDirection: 'column' }}>
          {rows.length === 0 && !list.isLoading ? <Empty>{t('feeNobodyOwes')}</Empty> : (
            <DataTable fixed columns={columns} rows={rows} rowKey={(r) => r.id} label={t('feeOwingTitle')} loading={list.isLoading}
              selected={selected} onSelect={(r) => setSelected(r.id)} onOpen={open} sort={sort} onSort={(s) => { setSort(s); setPage(1); }} />
          )}
          {meta && <Pager page={page} lastPage={meta.last_page} perPage={PER_PAGE} total={meta.total} onPage={setPage} />}
        </div>
      </div>
    </Dialog>
  );
}
