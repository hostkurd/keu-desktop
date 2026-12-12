import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { ApiError, api, type Page, type Single } from '../../lib/api';
import { useAuth } from '../../lib/auth';
import { useI18n } from '../../lib/i18n';
import { useLookups } from '../../lib/lookups';
import type { BureauRef, EngineerRef, LookupEntry, Payment, Subscription } from '../../lib/types';
import { Button, Checkbox, DateField, Field, SelectField, TextField } from '../../ui/controls';
import { Icon } from '../../ui/Icon';
import { LookupPicker } from '../../ui/LookupPicker';
import { Dialog, useToast } from '../../ui/popups';
import { BureauSearch, EngineerSearch } from '../../ui/SearchBoxes';
import { DayTotalsDialog } from './DayTotalsDialog';
import { ReceiptDialog } from './ReceiptDialog';
import { VoidDialog } from './VoidDialog';
import { formatAmount } from './amount';
import { today, useMoney } from './common';
import { PaymentTypesDialog } from './PaymentTypesDialog';

/* ---- Opening the payment dialogs from anywhere -------------------------- */

/** What a new payment starts with, such as the engineer or bureau it was opened from. */
export type PaymentPreset = {
  engineer?: { id: number; ref: EngineerRef };
  bureau?: BureauRef;
  projectId?: number;
};

type Payments = {
  newPayment: (preset?: PaymentPreset) => void;
  receipt: (payment: Payment) => void;
  voidPayment: (payment: Payment) => void;
  dayTotals: (day?: string) => void;
  paymentTypes: () => void;
};

const PaymentsContext = createContext<Payments>({ newPayment: () => {}, receipt: () => {}, voidPayment: () => {}, dayTotals: () => {}, paymentTypes: () => {} });

/** Lets any screen record a payment, print a receipt, void a payment or show a day's totals. */
export function usePayments() {
  return useContext(PaymentsContext);
}

type Open =
  | { kind: 'new'; preset: PaymentPreset; n: number }
  | { kind: 'receipt'; payment: Payment; n: number }
  | { kind: 'void'; payment: Payment; n: number }
  | { kind: 'day'; day: string; n: number };

export function PaymentsProvider({ children }: { children: ReactNode }) {
  const [open, setOpen] = useState<Open | null>(null);
  const n = useRef(0);
  const newPayment = useCallback((preset: PaymentPreset = {}) => setOpen({ kind: 'new', preset, n: ++n.current }), []);
  const receipt = useCallback((payment: Payment) => setOpen({ kind: 'receipt', payment, n: ++n.current }), []);
  const voidPayment = useCallback((payment: Payment) => setOpen({ kind: 'void', payment, n: ++n.current }), []);
  const dayTotals = useCallback((day: string = today()) => setOpen({ kind: 'day', day, n: ++n.current }), []);
  const [types, setTypes] = useState(false);
  const paymentTypes = useCallback(() => setTypes(true), []);
  const value = useMemo(() => ({ newPayment, receipt, voidPayment, dayTotals, paymentTypes }), [newPayment, receipt, voidPayment, dayTotals, paymentTypes]);
  const close = () => setOpen(null);
  return (
    <PaymentsContext.Provider value={value}>
      {children}
      {open?.kind === 'new' && <PaymentDialog key={open.n} preset={open.preset} onClose={close} onSaved={(p, print) => (print ? receipt(p) : close())} />}
      {open?.kind === 'receipt' && <ReceiptDialog key={open.n} payment={open.payment} onClose={close} />}
      {open?.kind === 'void' && <VoidDialog key={open.n} payment={open.payment} onClose={close} />}
      {open?.kind === 'day' && <DayTotalsDialog key={open.n} day={open.day} onClose={close} />}
      {types && <PaymentTypesDialog onClose={() => setTypes(false)} />}
    </PaymentsContext.Provider>
  );
}

/* ---- The new payment form ----------------------------------------------- */

type ProjectChoice = { id: number; name: string; currency: 'IQD' | 'USD'; tax: string | null; paid: string; remaining: string | null };
type Values = {
  payer: 'engineer' | 'bureau';
  engineer: { id: number; ref: EngineerRef } | null;
  bureau: BureauRef | null;
  type_id: string;
  subscription_id: string;
  installment_no: string;
  project_id: string;
  for_year: string;
  amount: string;
  currency: 'IQD' | 'USD';
  receipt_no: string;
  paid_on: string;
  paid_by_name: string;
  note: string;
};

const PRINT_KEY = 'keu.printAfterSave';
const THIS_YEAR = new Date().getFullYear();

const amountNumber = (v: string) => Number(v.replace(/,/g, ''));
const plain = (v: string | number | null | undefined) => (v === null || v === undefined ? '' : formatAmount(String(Number(v))));

function PaymentDialog({ preset, onClose, onSaved }: { preset: PaymentPreset; onClose: () => void; onSaved: (p: Payment, print: boolean) => void }) {
  const { t, number } = useI18n();
  const { can } = useAuth();
  const { paymentTypes } = usePayments();
  const canManageTypes = can('lookups.manage');
  const lookups = useLookups();
  const money = useMoney();
  const toast = useToast();
  const queryClient = useQueryClient();
  const canEngineer = can('payments.engineers.create');
  const canBureau = can('payments.bureaus.create');

  const [v, setV] = useState<Values>(() => ({
    payer: preset.engineer ? 'engineer' : preset.bureau || !canEngineer ? 'bureau' : 'engineer',
    engineer: preset.engineer ?? null,
    bureau: preset.bureau ?? null,
    type_id: '', subscription_id: '', installment_no: '', project_id: preset.projectId ? String(preset.projectId) : '',
    for_year: String(THIS_YEAR), amount: '', currency: 'IQD', receipt_no: '', paid_on: today(), paid_by_name: '', note: '',
  }));
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const [printAfter, setPrintAfter] = useState(() => localStorage.getItem(PRINT_KEY) !== '0');
  const idempotency = useRef(crypto.randomUUID());
  const set = <K extends keyof Values>(key: K, value: Values[K]) => {
    setV((old) => ({ ...old, [key]: value }));
    setErrors((e) => ({ ...e, [key]: '' }));
  };

  const types = lookups.list('payment-types');
  const typeFilter = (e: LookupEntry) => e.is_active && (v.payer === 'engineer' ? e.applies_to === 'engineer' : e.applies_to === 'bureau' || e.applies_to === 'project');
  const type = types.find((e) => String(e.id) === v.type_id) ?? null;
  const isProject = type?.applies_to === 'project';
  /** The old "yearly renewal" type is the subscription payment. */
  const isSubscriptionType = type?.legacy_id === 1;
  const noEngineerTypes = v.payer === 'engineer' && !types.some(typeFilter);

  // A bureau payment type that isn't for a project: the bureau's subscription years.
  const subs = useQuery({
    queryKey: ['bureau', v.bureau?.id, 'subscriptions'],
    queryFn: () => api.get<Single<Subscription[]>>(`/bureaus/${v.bureau!.id}/subscriptions`).then((r) => r.data),
    enabled: v.payer === 'bureau' && !!v.bureau && !!type && !isProject,
  });
  const projects = useQuery({
    queryKey: ['payment-projects', v.bureau?.id],
    queryFn: () => api.get<Single<ProjectChoice[]>>('/payments/projects', { bureau_id: v.bureau!.id }).then((r) => r.data),
    enabled: v.payer === 'bureau' && !!v.bureau && isProject,
  });
  const last = useQuery({
    queryKey: ['engineer', v.engineer?.id, 'payments', 'last', v.type_id],
    queryFn: () => api.get<Page<Payment>>(`/engineers/${v.engineer!.id}/payments`, { 'filter[type_id]': v.type_id, voided: false, per_page: 1, sort: '-paid_on' }).then((r) => r.data[0] ?? null),
    enabled: v.payer === 'engineer' && !!v.engineer && !!type,
  });

  // Opened from a project: start on the supervision tax type.
  const projectType = types.find((e) => e.is_active && e.applies_to === 'project');
  useEffect(() => {
    if (preset.projectId && projectType && !v.type_id) set('type_id', String(projectType.id));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [projectType]);

  const sub = subs.data?.find((s) => String(s.id) === v.subscription_id) ?? null;
  const project = projects.data?.find((p) => String(p.id) === v.project_id) ?? null;

  // Subscription type: start on the oldest year that still has something to pay.
  const subsReady = subs.data;
  useEffect(() => {
    if (!subsReady) return;
    if (!isSubscriptionType) return set('subscription_id', '');
    const open = [...subsReady].sort((a, b) => a.year - b.year).find((s) => Number(s.remaining) > 0);
    set('subscription_id', open ? String(open.id) : '');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [subsReady, isSubscriptionType]);

  // The chosen subscription sets the currency, the next installment and its amount.
  useEffect(() => {
    if (!sub) return;
    const next = Math.min(sub.payments_count + 1, sub.installments);
    const amount = Math.min(Number(sub.installment_amount), Number(sub.remaining)) || Number(sub.installment_amount);
    setV((old) => ({ ...old, currency: sub.currency, for_year: String(sub.year), installment_no: sub.installments > 1 ? String(next) : '', amount: plain(amount) }));
  }, [sub]);

  // The chosen project sets the currency and what is still owed.
  useEffect(() => {
    if (!project) return;
    setV((old) => ({ ...old, currency: project.currency, amount: project.remaining && Number(project.remaining) > 0 ? plain(project.remaining) : old.amount }));
  }, [project]);

  const switchPayer = (payer: Values['payer']) => setV((old) => ({ ...old, payer, type_id: '', subscription_id: '', installment_no: '', project_id: '' }));

  const save = async () => {
    const e: Record<string, string> = {};
    if (v.payer === 'engineer' && !v.engineer) e.engineer = t('payRequired');
    if (v.payer === 'bureau' && !v.bureau) e.bureau = t('payRequired');
    if (!v.type_id) e.type_id = t('payRequired');
    if (isProject && !v.project_id) e.project_id = t('payRequired');
    if (!(amountNumber(v.amount) > 0)) e.amount = t('payRequired');
    if (v.receipt_no.trim() === '') e.receipt_no = t('payRequired');
    if (!/^\d{4}-\d{2}-\d{2}$/.test(v.paid_on)) e.paid_on = 'YYYY-MM-DD';
    if (Object.values(e).some(Boolean)) return setErrors(e);

    const body = {
      engineer_id: v.payer === 'engineer' ? v.engineer!.id : null,
      bureau_id: v.payer === 'bureau' ? v.bureau!.id : null,
      type_id: Number(v.type_id),
      subscription_id: sub ? sub.id : null,
      installment_no: sub && v.installment_no ? Number(v.installment_no) : null,
      project_id: isProject && v.project_id ? Number(v.project_id) : null,
      for_year: isProject ? Number(v.paid_on.slice(0, 4)) : Number(v.for_year),
      amount: amountNumber(v.amount),
      currency: v.currency,
      receipt_no: v.receipt_no.trim(),
      paid_on: v.paid_on,
      paid_by_name: v.paid_by_name.trim() || null,
      note: v.note.trim() || null,
    };
    setBusy(true);
    try {
      const saved = await api.post<Single<Payment>>('/payments', body, { 'Idempotency-Key': idempotency.current });
      localStorage.setItem(PRINT_KEY, printAfter ? '1' : '0');
      toast(`${t('paySavedReceipt')} ${saved.data.receipt_no ?? ''}`);
      void queryClient.invalidateQueries();
      onSaved(saved.data, printAfter);
    } catch (err) {
      if (err instanceof ApiError && err.status === 422) {
        const map: Record<string, string> = {};
        for (const key of Object.keys(err.errors)) {
          const message = err.field(key) ?? '';
          const field = key === 'engineer_id' ? (v.payer === 'engineer' ? 'engineer' : 'bureau') : key === 'bureau_id' ? 'bureau' : key === 'subscription_id' ? 'subscription_id' : key;
          map[field] = key === 'receipt_no' && /already used/i.test(message) ? t('payDuplicate') : message;
        }
        setErrors(map);
        if (map.receipt_no) idempotency.current = crypto.randomUUID();
      } else {
        toast(err instanceof ApiError ? err.message : t('error'), 'bad');
      }
    } finally {
      setBusy(false);
    }
  };

  const years = Array.from({ length: 8 }, (_, i) => THIS_YEAR + 1 - i);
  const box = (content: ReactNode) => <div className="pay-box">{content}</div>;
  const lockedCurrency = !!sub || !!project;
  const payerOptions = [
    { value: 'engineer' as const, label: <><Icon name="user" size={15} />{t('engineer')}</>, disabled: !canEngineer },
    { value: 'bureau' as const, label: <><Icon name="building" size={15} />{t('bureau')}</>, disabled: !canBureau },
  ];

  return (
    <Dialog
      title={t('payNew')} subtitle={t('payNewSub')} icon="money" iconTone="green" width={660} closeOnOverlay={false} onClose={onClose}
      onKeyDown={(e) => { if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') { e.preventDefault(); void save(); } }}
      footer={
        <>
          <Checkbox label={t('payPrintAfter')} checked={printAfter} onValue={setPrintAfter} />
          <span className="grow" />
          <Button onClick={onClose}>{t('cancel')}</Button>
          <Button variant="primary" icon="save" busy={busy} shortcut="Ctrl+Enter" onClick={() => void save()}>{t('save')}</Button>
        </>
      }
    >
      <div className="form-grid cols-2" style={{ padding: 0 }}>
        <Field label={t('payPayer')}>
          {() => (
            <div className="seg" role="radiogroup" aria-label={t('payPayer')}>
              {payerOptions.map((o) => (
                <button key={o.value} type="button" role="radio" aria-checked={v.payer === o.value} className={v.payer === o.value ? 'on' : ''} disabled={o.disabled} onClick={() => switchPayer(o.value)}>{o.label}</button>
              ))}
            </div>
          )}
        </Field>
        {v.payer === 'engineer' ? (
          <EngineerSearch label={t('engineer')} required value={v.engineer?.id ?? null} shown={v.engineer?.ref} error={errors.engineer}
            onValue={(id, ref) => set('engineer', id && ref ? { id, ref } : null)} />
        ) : (
          <BureauSearch label={t('bureau')} required value={v.bureau?.id ?? null} shown={v.bureau} error={errors.bureau}
            onValue={(_, ref) => setV((old) => ({ ...old, bureau: ref, subscription_id: '', project_id: '' }))} />
        )}

        <LookupPicker label={t('payType')} type="payment-types" required value={v.type_id} filter={typeFilter} error={errors.type_id}
          onValue={(id) => setV((old) => {
            // A type with a default amount fills it in; subscriptions and projects then set their own.
            const chosen = types.find((e) => String(e.id) === id);
            const fill = chosen?.default_amount && id !== old.type_id ? { amount: plain(chosen.default_amount), currency: chosen.default_currency ?? old.currency } : {};
            return { ...old, ...fill, type_id: id, subscription_id: '', installment_no: '', project_id: id === old.type_id ? old.project_id : '' };
          })} />
        {isProject ? (
          <SelectField label={t('project')} required value={v.project_id} error={errors.project_id} placeholder={t('payChooseProject')} disabled={!v.bureau}
            onValue={(id) => set('project_id', id)}
            options={(projects.data ?? []).map((p) => ({ value: String(p.id), label: p.remaining !== null ? `\u2068${p.name}\u2069 — ${t('payRemaining')}: ${number(Number(p.remaining))} ${p.currency}` : `\u2068${p.name}\u2069` }))} />
        ) : v.payer === 'bureau' && (subs.data?.length ?? 0) > 0 ? (
          <SelectField label={t('paySubYear')} value={v.subscription_id} error={errors.subscription_id} placeholder={t('payNoSub')}
            onValue={(id) => setV((old) => ({ ...old, subscription_id: id, installment_no: '' }))}
            options={[...(subs.data ?? [])].sort((a, b) => b.year - a.year).map((s) => ({ value: String(s.id), label: `${s.year} — ${t('payRemaining')}: ${number(Number(s.remaining))} ${s.currency}` }))} />
        ) : (
          <SelectField label={t('forYear')} value={v.for_year} onValue={(y) => set('for_year', y)} options={years.map((y) => ({ value: String(y), label: String(y) }))} />
        )}

        {noEngineerTypes && <div className="span-2">{box(<>
          <span className="c-red grow">{t('payNoEngineerTypes')}</span>
          {canManageTypes && <Button size="sm" icon="plus" onClick={paymentTypes}>{t('payAddTypes')}</Button>}
        </>)}</div>}
        {sub && sub.status && (
          <Field label={`${t('subscription')} ${sub.year}`} className="span-2">
            {() => box(<>
              <span className="grow">{t('payDue')}: <b className="ltr">{money(sub.amount_due, sub.currency)}</b>{sub.installments > 1 ? ` · ${sub.installments} ${t('installmentsWord')}` : ''}</span>
              <span>{t('payPaid')}: <b className="ltr">{money(sub.paid)}</b></span>
              <span>{t('payRemaining')}: <b className="ltr" style={{ color: 'var(--warn)' }}>{money(sub.remaining, sub.currency)}</b></span>
            </>)}
          </Field>
        )}
        {project && (
          <Field label={t('supervisionTax')} className="span-2">
            {() => box(<>
              <span className="grow">{t('taxDue')}: <b className="ltr">{money(project.tax, project.currency)}</b></span>
              <span>{t('payPaid')}: <b className="ltr">{money(project.paid)}</b></span>
              <span>{t('payRemaining')}: <b className="ltr" style={{ color: 'var(--warn)' }}>{money(project.remaining, project.currency)}</b></span>
            </>)}
          </Field>
        )}
        {isProject && v.bureau && projects.data?.length === 0 && <div className="span-2">{box(<span className="muted">{t('payNoProjects')}</span>)}</div>}
        {v.payer === 'engineer' && v.engineer && type && last.isSuccess && (
          <Field label={t('payLast')} className="span-2">
            {() => box(last.data
              ? <span>{last.data.for_year ?? ''} · {t('payColReceipt')} <span className="ltr">{last.data.receipt_no ?? '—'}</span> · <span className="ltr">{last.data.paid_on}</span> · <b className="ltr">{money(last.data.amount, last.data.currency)}</b></span>
              : <span className="muted">{t('payNoneYet')}</span>)}
          </Field>
        )}

        {sub && sub.installments > 1 && (
          <Field label={t('payInstallment')} className="span-2">
            {() => (
              <div className="seg" role="radiogroup" aria-label={t('payInstallment')}>
                {Array.from({ length: sub.installments }, (_, i) => String(i + 1)).map((no) => {
                  const done = Number(no) <= sub.payments_count;
                  return (
                    <button key={no} type="button" role="radio" aria-checked={v.installment_no === no} className={v.installment_no === no ? 'on' : ''} disabled={done && v.installment_no !== no}
                      onClick={() => set('installment_no', no)}>
                      {done && <Icon name="check" size={13} className="c-green" />}{no} {t('payOf')} {sub.installments}
                    </button>
                  );
                })}
              </div>
            )}
          </Field>
        )}
        <TextField label={t('amount')} required ltr className="amount-input" value={v.amount} error={errors.amount} inputMode="decimal"
          onValue={(x) => set('amount', formatAmount(x))} />
        <Field label={t('currency')} hint={sub ? t('paySameCurrency') : project ? t('paySameCurrencyProject') : undefined}>
          {() => (
            <div className="seg" role="radiogroup" aria-label={t('currency')}>
              {(['IQD', 'USD'] as const).map((c) => (
                <button key={c} type="button" role="radio" aria-checked={v.currency === c} className={v.currency === c ? 'on' : ''} disabled={lockedCurrency} onClick={() => set('currency', c)}>{c}</button>
              ))}
            </div>
          )}
        </Field>
        <TextField label={t('payReceiptNo')} required ltr value={v.receipt_no} error={errors.receipt_no} hint={t('payReceiptHint')} inputMode="numeric" maxLength={50}
          onValue={(x) => set('receipt_no', x)} />
        <DateField label={t('paidOn')} required value={v.paid_on} error={errors.paid_on} onValue={(x) => set('paid_on', x)} />
        <TextField label={t('payHandedBy')} value={v.paid_by_name} placeholder={t('payOptional')} maxLength={200} onValue={(x) => set('paid_by_name', x)} />
        <TextField label={t('note')} value={v.note} placeholder={t('payOptional')} maxLength={5000} error={errors.note} onValue={(x) => set('note', x)} />
      </div>
    </Dialog>
  );
}
