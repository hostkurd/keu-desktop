import { useMemo, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { ApiError, api, type Single } from '../../lib/api';
import { useAuth } from '../../lib/auth';
import { useI18n } from '../../lib/i18n';
import type { Payment } from '../../lib/types';
import { Button, Checkbox, Chip, DateField, Spinner, TextField } from '../../ui/controls';
import { Icon } from '../../ui/Icon';
import { LoadFailed } from '../../ui/connection';
import { Dialog, useToast } from '../../ui/popups';
import { useEngineerFees, type FeeYear } from '../fees/feesApi';
import { useMoney, usePaymentType } from './common';
import { useEditText, type EditWord } from './editText';

/** What a year is, before or after the correction. */
type Mark = 'this' | 'old' | 'other' | 'exempt' | 'open' | 'gap';
const WORD: Record<Mark, EditWord> = { this: 'thisReceipt', old: 'oldReceipt', other: 'otherReceipt', exempt: 'exempt', open: 'notPaid', gap: 'covered' };
const TONE: Record<Mark, 'ok' | 'warn' | 'bad' | 'mute'> = { this: 'ok', old: 'ok', other: 'ok', exempt: 'warn', open: 'bad', gap: 'mute' };

function markOf(y: FeeYear, payment: Payment): Mark | null {
  if (payment.years?.includes(y.year)) return 'this';
  if (y.state === 'joined' || y.state === 'not_member') return null;
  if (y.payment) return 'other';
  if (y.state === 'old') return 'old';
  if (y.state === 'exempt') return 'exempt';
  return y.state === 'unrecorded' ? 'gap' : 'open';
}

/**
 * Corrects a yearly fee payment entered with a mistake (payments.engineers.edit):
 * which years it paid, which are exempt, and the receipt's own details. The
 * amount always follows from the years; a changed amount must be confirmed
 * against the paper receipt, and a reason is always needed.
 */
export function EditPaymentDialog({ payment, onClose }: { payment: Payment; onClose: () => void }) {
  const { t, number } = useI18n();
  const w = useEditText();
  const { can } = useAuth();
  const money = useMoney();
  const typeName = usePaymentType();
  const toast = useToast();
  const queryClient = useQueryClient();
  const fees = useEngineerFees(payment.engineer_id);
  const [picked, setPicked] = useState<Record<number, Mark>>({});
  const [receipt, setReceipt] = useState(payment.receipt_no ?? '');
  const [paidOn, setPaidOn] = useState(payment.paid_on);
  const [handed, setHanded] = useState(payment.paid_by_name ?? '');
  const [note, setNote] = useState(payment.note ?? '');
  const [reason, setReason] = useState('');
  const [confirmed, setConfirmed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const canExempt = can('payments.engineers.exempt');
  const thisYear = new Date().getFullYear();

  const rows = useMemo(() => (fees.data?.years ?? [])
    .map((y) => ({ y, now: markOf(y, payment) }))
    .filter((r): r is { y: FeeYear; now: Mark } => r.now !== null)
    .sort((a, b) => b.y.year - a.y.year), [fees.data, payment]);
  const chosen = (r: { y: FeeYear; now: Mark }) => picked[r.y.year] ?? r.now;
  // Years before the last old receipt are not owed only because of it: they open when it goes.
  const lastOld = Math.max(0, ...rows.filter((r) => chosen(r) === 'old').map((r) => r.y.year));
  const after = (r: { y: FeeYear; now: Mark }): Mark => {
    const mark = chosen(r);
    return mark === 'gap' && r.y.year > lastOld ? 'open' : mark;
  };
  const gaps = rows.filter((r) => r.now === 'gap');
  const opened = gaps.filter((r) => after(r) === 'open').map((r) => r.y.year);
  const anchor = Math.max(0, ...rows.filter((r) => r.now === 'old').map((r) => r.y.year));

  // A year this payment already paid keeps the amount it was paid with.
  const feeOf = (r: { y: FeeYear; now: Mark }) => Number((r.now === 'this' ? payment.year_amounts?.[r.y.year] : r.y.fee) ?? 0);
  const amount = rows.filter((r) => after(r) === 'this').reduce((sum, r) => sum + feeOf(r), 0);
  const owed = rows.filter((r) => after(r) === 'open' && r.y.year <= thisYear).reduce((sum, r) => sum + Number(r.y.fee ?? 0), 0);
  const amountChanged = !!fees.data && Math.abs(amount - Number(payment.amount)) > 0.005;
  const changed = rows.filter((r) => after(r) !== r.now);
  const details = ([
    [t('payReceiptNo'), payment.receipt_no ?? '', receipt], [t('paidOn'), payment.paid_on, paidOn],
    [t('payHandedBy'), payment.paid_by_name ?? '', handed], [t('note'), payment.note ?? '', note],
  ] as const).filter(([, a, b]) => a !== b.trim());
  const dirty = changed.length > 0 || details.length > 0;

  const set = (year: number, mark: Mark) => {
    setPicked((p) => ({ ...p, [year]: mark }));
    setConfirmed(false);
    setErrors({});
  };
  const options = (r: { y: FeeYear; now: Mark }): Mark[] => {
    if (r.now === 'gap') return after(r) === 'gap' ? [] : ['exempt', 'open'];
    if (r.now === 'other' || (r.now === 'exempt' && !canExempt)) return [];
    if (r.now === 'old') return ['old', 'exempt', 'open'];
    // Another receipt paid part of this year too: it cannot be exempt.
    if (r.now === 'this' && (r.y.payment?.payments ?? 1) > 1) return ['this', 'open'];
    return r.y.year > thisYear && r.now !== 'exempt' ? ['this', 'open'] : ['this', 'exempt', 'open'];
  };

  const save = async () => {
    const e: Record<string, string> = {};
    if (receipt.trim() === '') e.receipt_no = t('payRequired');
    if (reason.trim() === '') e.reason = t('payRequired');
    if (amountChanged && !confirmed) e.confirm = t('payRequired');
    setErrors(e);
    if (Object.keys(e).length > 0) return;
    const years = (mark: Mark) => rows.filter((r) => after(r) === mark).map((r) => r.y.year);
    setBusy(true);
    try {
      await api.put<Single<Payment>>(`/payments/${payment.id}`, {
        old_years: payment.years, years: years('this'), exempt: changed.filter((r) => after(r) === 'exempt').map((r) => r.y.year), open: changed.filter((r) => after(r) === 'open').map((r) => r.y.year),
        amount, receipt_no: receipt.trim(), paid_on: paidOn, paid_by_name: handed.trim() || null, note: note.trim() || null, reason: reason.trim(),
      });
      await queryClient.invalidateQueries();
      toast(w('saved'));
      onClose();
    } catch (err) {
      if (err instanceof ApiError && err.status === 422) {
        const found = Object.fromEntries(Object.keys(err.errors).map((k) => [k.split('.')[0], err.field(k) ?? '']));
        if (found.exempt || found.amount || found.id) found.years = found.exempt || found.amount || found.id;
        setErrors(/already used/i.test(found.receipt_no ?? '') ? { ...found, receipt_no: t('payDuplicate') } : found);
      } else if (err instanceof ApiError && err.status === 409) toast(w('changed'), 'bad');
      else toast(err instanceof ApiError ? err.message : t('error'), 'bad');
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog title={w('title')} subtitle={w('sub')} icon="edit" width={1060} height={760} bare closeOnOverlay={false} onClose={onClose}
      onKeyDown={(e) => { if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') { e.preventDefault(); if (dirty && fees.data && amount > 0) void save(); } }}
      footer={<>
        <span className="grow" />
        <Button onClick={onClose}>{t('cancel')}</Button>
        <Button variant="primary" icon="save" busy={busy} disabled={!dirty || !fees.data || amount <= 0} shortcut="Ctrl+Enter" onClick={() => void save()}>{w('save')}</Button>
      </>}>
      <div className="payf">
        <div className="payf-main">
          {fees.error && !fees.data && <LoadFailed error={fees.error} onRetry={() => void fees.refetch()} onClose={onClose} />}
          <section className="payf-group">
            <header><Icon name="calendar" size={15} /><span className="grow">{w('years')}</span>{fees.isLoading && <Spinner size={14} />}</header>
            <div className="col" style={{ padding: 14, gap: 10 }}>
              {opened.length > 0 && (
                <div className="payf-note" style={{ alignItems: 'center' }}>
                  <Icon name="alert" size={16} />
                  <span className="grow">{w('gap', { from: Math.min(...gaps.map((r) => r.y.year)), to: Math.max(...gaps.map((r) => r.y.year)), year: anchor, n: number(gaps.length) })}</span>
                  {canExempt && <Button size="sm" icon="check" onClick={() => setPicked((p) => ({ ...p, ...Object.fromEntries(opened.map((y) => [y, 'exempt' as Mark])) }))}>{w('gapFix')}</Button>}
                </div>
              )}
              <div className="payf-years-wrap" style={{ maxHeight: 256, minHeight: 120 }}><table className="payf-years">
                <thead><tr>
                  <th style={{ width: 70 }}>{t('feeYear')}</th>
                  <th style={{ width: 150 }}>{w('now')}</th>
                  <th>{w('after')}</th>
                  <th className="num" style={{ width: 110 }}>{t('feeFee')}</th>
                </tr></thead>
                <tbody>
                  {rows.map((r) => {
                    const mark = after(r);
                    const list = options(r);
                    return (
                      <tr key={r.y.year} className={mark !== r.now ? 'changed' : undefined}>
                        <td><b className="ltr">{r.y.year}</b></td>
                        <td><Chip tone={TONE[r.now]}>{w(WORD[r.now])}</Chip></td>
                        <td>{list.length === 0 ? <span className="muted">{w(WORD[mark])}</span> : (
                          <div className="seg small payf-mark" role="radiogroup" aria-label={String(r.y.year)}>
                            {list.map((m) => (
                              <button key={m} type="button" role="radio" aria-checked={mark === m} className={mark === m ? `on ${m}` : ''}
                                disabled={(m === 'exempt' && !canExempt) || (m === 'this' && r.now !== 'this' && !r.y.fee)} onClick={() => set(r.y.year, m)}>{w(WORD[m])}</button>
                            ))}
                          </div>
                        )}</td>
                        <td className="num"><b className={`ltr${mark === 'this' || mark === 'open' ? '' : ' struck'}`}>{r.y.fee || r.now === 'this' ? money(feeOf(r), 'IQD') : '—'}</b></td>
                      </tr>
                    );
                  })}
                </tbody>
              </table></div>
              {fees.data && amount <= 0 && <span className="c-red small">{w('atLeastOne')}</span>}
              {errors.years && <span className="c-red small">{errors.years}</span>}
            </div>
          </section>

          <section className="payf-group">
            <header><Icon name="receipt" size={15} /><span className="grow">{w('receipt')}</span></header>
            <div className="form-grid cols-2">
              <TextField label={t('payReceiptNo')} required ltr value={receipt} error={errors.receipt_no} inputMode="numeric" maxLength={50} onValue={setReceipt} />
              <DateField label={t('paidOn')} required value={paidOn} error={errors.paid_on} onValue={setPaidOn} />
              <TextField label={t('payHandedBy')} value={handed} placeholder={t('payOptional')} maxLength={200} onValue={setHanded} />
              <TextField label={t('note')} value={note} placeholder={t('payOptional')} maxLength={5000} onValue={setNote} />
            </div>
          </section>

          <TextField label={w('why')} required value={reason} error={errors.reason} placeholder={w('whyPh')} maxLength={255} onValue={(x) => { setReason(x); setErrors((e) => ({ ...e, reason: '' })); }} />
        </div>

        <aside className="payf-side">
          <div className="payf-payer">
            <span className="payf-avatar"><Icon name="user" size={20} /></span>
            <span className="col" style={{ minWidth: 0 }}>
              <b className="payf-name">{payment.payer_name}</b>
              <span className="muted small"><bdi>KEU {payment.payer_no}</bdi> · {typeName(payment)}</span>
            </span>
          </div>
          <div className="payf-side-title">{w('changes')}</div>
          {!dirty ? <span className="muted small">{w('none')}</span> : (
            <dl className="payf-lines">
              {(['this', 'exempt', 'open'] as const).map((m) => {
                const list = changed.filter((r) => after(r) === m).map((r) => r.y.year).sort();
                return list.length > 0 && <div key={m} style={{ display: 'contents' }}><dt>{w(WORD[m])}</dt><dd className={`ltr ${m === 'exempt' ? 'c-amber' : m === 'open' ? 'c-red' : 'c-green'}`}>{list.join(', ')}</dd></div>;
              })}
              {details.map(([label, , now]) => <div key={label} style={{ display: 'contents' }}><dt>{label}</dt><dd>{now || '—'}</dd></div>)}
            </dl>
          )}
          <div className="grow" />
          {amountChanged && (
            <div className="payf-note" style={{ flexDirection: 'column', gap: 8 }}>
              <span>{w('amountNote', { day: payment.paid_on })}</span>
              <Checkbox label={<b>{w('confirm', { amount: `\u2066${money(amount, 'IQD').replace(' ', '\u00a0')}\u2069` })}</b>} checked={confirmed} onValue={(on) => { setConfirmed(on); setErrors((e) => ({ ...e, confirm: '' })); }} />
              {errors.confirm && <span className="c-red">{errors.confirm}</span>}
            </div>
          )}
          <dl className="payf-lines">
            {amountChanged && <><dt>{w('before')}</dt><dd className="ltr struck-out">{money(payment.amount, 'IQD')}</dd></>}
            <dt>{w('owedAfter')}</dt><dd className={`ltr ${owed > 0 ? 'c-red' : 'c-green'}`}>{fees.data ? money(owed, 'IQD') : '—'}</dd>
          </dl>
          <div className="payf-total">
            <span>{amountChanged ? w('newAmount') : w('amount')}</span>
            <b className="ltr">{money(fees.data ? amount : payment.amount, 'IQD')}</b>
          </div>
        </aside>
      </div>
    </Dialog>
  );
}
