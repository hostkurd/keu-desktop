import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { ApiError, api, type Page, type Single } from '../../lib/api';
import { useAuth } from '../../lib/auth';
import { useI18n } from '../../lib/i18n';
import { useLookups } from '../../lib/lookups';
import { priceFor, usePrices } from '../../lib/prices';
import type { Bureau, BureauRef, EngineerRef, LookupEntry, Payment, Subscription } from '../../lib/types';
import { Button, Checkbox, DateField, Field, SelectField, TextField } from '../../ui/controls';
import { Icon } from '../../ui/Icon';
import { LookupPicker } from '../../ui/LookupPicker';
import { Dialog, useToast } from '../../ui/popups';
import { BureauSearch, EngineerSearch } from '../../ui/SearchBoxes';
import { DayTotalsDialog } from './DayTotalsDialog';
import { ReceiptDialog } from './ReceiptDialog';
import { VoidDialog } from './VoidDialog';
import { EditPaymentDialog } from './EditPaymentDialog';
import { formatAmount } from './amount';
import { today, useMoney } from './common';
import { PaymentTypesDialog } from './PaymentTypesDialog';
import { useEngineerFees } from '../fees/feesApi';
import { calculateTax, ratesOf, useAreaTaxTables, type TaxKind } from '../../lib/areaTax';
import { Code } from '../projects/common';
import { Similar } from '../projects/NewProject';
import { projectCodeIn } from '../projects/projectScan';
import { owes, useAccount } from '../bureaus/status/data';
import { projectMessage, useProjectText } from '../projects/projectText';
import { AreaInput, TaxBreakdown } from '../projects/Taxes';
import { useTaxText } from '../projects/taxText';
import { useEngineerDialog } from '../engineers/EngineerDialog';

/* ---- Opening the payment dialogs from anywhere -------------------------- */

/** What a new payment starts with, such as the engineer or bureau it was opened from. */
export type PaymentPreset = {
  engineer?: { id: number; ref: EngineerRef };
  bureau?: BureauRef;
  projectId?: number;
  /** Engineer yearly fee: the years to pay (opens on the yearly fee type). */
  years?: number[];
  /** Bureau yearly renewal: the year to pay (opens on the renewal type). */
  renewalYear?: number;
  /** Start on the payment type with this system key (such as a letter fee), with this amount and note. */
  systemKey?: string;
  amount?: number;
  note?: string;
  /** Told about the saved payment (such as a letter linking its fee). */
  onSaved?: (payment: Payment) => void;
};

type Payments = {
  newPayment: (preset?: PaymentPreset) => void;
  receipt: (payment: Payment) => void;
  voidPayment: (payment: Payment) => void;
  /** Corrects an engineer yearly fee payment (payments.engineers.edit). */
  editPayment: (payment: Payment) => void;
  dayTotals: (day?: string) => void;
  paymentTypes: () => void;
};

const PaymentsContext = createContext<Payments>({ newPayment: () => {}, receipt: () => {}, voidPayment: () => {}, editPayment: () => {}, dayTotals: () => {}, paymentTypes: () => {} });

/** Lets any screen record a payment, print a receipt, void a payment or show a day's totals. */
export function usePayments() {
  return useContext(PaymentsContext);
}

type Open =
  | { kind: 'new'; preset: PaymentPreset; n: number }
  | { kind: 'receipt'; payment: Payment; n: number }
  | { kind: 'void'; payment: Payment; n: number }
  | { kind: 'edit'; payment: Payment; n: number }
  | { kind: 'day'; day: string; n: number };

export function PaymentsProvider({ children }: { children: ReactNode }) {
  const [open, setOpen] = useState<Open | null>(null);
  const n = useRef(0);
  const newPayment = useCallback((preset: PaymentPreset = {}) => setOpen({ kind: 'new', preset, n: ++n.current }), []);
  const receipt = useCallback((payment: Payment) => setOpen({ kind: 'receipt', payment, n: ++n.current }), []);
  const voidPayment = useCallback((payment: Payment) => setOpen({ kind: 'void', payment, n: ++n.current }), []);
  const editPayment = useCallback((payment: Payment) => setOpen({ kind: 'edit', payment, n: ++n.current }), []);
  const dayTotals = useCallback((day: string = today()) => setOpen({ kind: 'day', day, n: ++n.current }), []);
  const [types, setTypes] = useState(false);
  const paymentTypes = useCallback(() => setTypes(true), []);
  const value = useMemo(() => ({ newPayment, receipt, voidPayment, editPayment, dayTotals, paymentTypes }), [newPayment, receipt, voidPayment, editPayment, dayTotals, paymentTypes]);
  const close = () => setOpen(null);
  return (
    <PaymentsContext.Provider value={value}>
      {children}
      {open?.kind === 'new' && <PaymentDialog key={open.n} preset={open.preset} onClose={close} onSaved={(p, print) => { open.preset.onSaved?.(p); if (print) receipt(p); else close(); }} />}
      {open?.kind === 'receipt' && <ReceiptDialog key={open.n} payment={open.payment} onClose={close} />}
      {open?.kind === 'void' && <VoidDialog key={open.n} payment={open.payment} onClose={close} />}
      {open?.kind === 'edit' && <EditPaymentDialog key={open.n} payment={open.payment} onClose={close} />}
      {open?.kind === 'day' && <DayTotalsDialog key={open.n} day={open.day} onClose={close} />}
      {types && <PaymentTypesDialog onClose={() => setTypes(false)} />}
    </PaymentsContext.Provider>
  );
}

/* ---- The new payment form ----------------------------------------------- */

/** A work of a project (GET /payments/projects); the work is null when the project has none yet. */
type ProjectChoice = { id: number; code: string; name: string; owner_name: string; work_id: number | null; bureau: BureauRef | null; currency: 'IQD' | 'USD'; tax_kind: TaxKind | null; size_m2: string | null; /** Without the work's own area. */ project_size_m2: string | null; tax: string | null; paid: string; remaining: string | null };
type Values = {
  payer: 'engineer' | 'bureau';
  engineer: { id: number; ref: EngineerRef } | null;
  bureau: BureauRef | null;
  type_id: string;
  subscription_id: string;
  installment_no: string;
  project_id: string;
  for_year: string;
  years: number[];
  amount: string;
  currency: 'IQD' | 'USD';
  receipt_no: string;
  paid_on: string;
  paid_by_name: string;
  note: string;
  /** Renewal for a year not opened yet: the year's price (opened with the payment). */
  year_amount: string;
};

const PRINT_KEY = 'keu.printAfterSave';
const THIS_YEAR = new Date().getFullYear();

const amountNumber = (v: string) => Number(v.replace(/,/g, ''));
const plain = (v: string | number | null | undefined) => (v === null || v === undefined ? '' : formatAmount(String(Number(v))));

function PaymentDialog({ preset, onClose, onSaved }: { preset: PaymentPreset; onClose: () => void; onSaved: (p: Payment, print: boolean) => void }) {
  const { t, number } = useI18n();
  const { can } = useAuth();
  const { paymentTypes } = usePayments();
  const openEngineer = useEngineerDialog();
  const canManageTypes = can('lists.payment-types');
  const lookups = useLookups();
  const money = useMoney();
  const toast = useToast();
  const queryClient = useQueryClient();
  const canEngineer = can('payments.engineers.create');
  const canBureau = can('payments.bureaus.create');
  const canExempt = can('payments.engineers.exempt');

  const [v, setV] = useState<Values>(() => ({
    payer: preset.engineer ? 'engineer' : preset.bureau || !canEngineer ? 'bureau' : 'engineer',
    engineer: preset.engineer ?? null,
    bureau: preset.bureau ?? null,
    type_id: '', subscription_id: '', installment_no: '', project_id: preset.projectId ? String(preset.projectId) : '',
    for_year: String(preset.renewalYear ?? THIS_YEAR), years: preset.years ?? [], amount: '', currency: 'IQD', receipt_no: '', paid_on: today(), paid_by_name: '', note: '', year_amount: '',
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
  const typeFilter = (e: LookupEntry) => e.is_active && e.system_key !== 'engineer_promotion' && (v.payer === 'engineer' ? e.applies_to === 'engineer' : e.applies_to === 'bureau' || e.applies_to === 'project');
  const type = types.find((e) => String(e.id) === v.type_id) ?? null;
  const isProject = type?.applies_to === 'project';
  /** A tax payment is only for a project record of the same tax. */
  const taxKind = isProject && type?.system_key?.startsWith('tax_') ? (type.system_key.slice(4) as TaxKind) : null;
  /** Design and Design checking tax: the amount comes from the area; a project not on the list yet is added with the payment. */
  const areaKind = taxKind === 'design' || taxKind === 'checking' ? taxKind : null;
  const w = useTaxText();
  const taxTables = useAreaTaxTables();
  const rates = areaKind ? ratesOf(taxTables.data, areaKind) : null;
  const [added, setAdded] = useState({ name: '', owner_name: '', size_m2: '' });
  const setNew = (change: Partial<typeof added>) => {
    setAdded((old) => ({ ...old, ...change }));
    setErrors((e) => ({ ...e, ...Object.fromEntries(Object.keys(change).map((k) => [`new_project.${k}`, ''])), project_id: '', amount: '' }));
  };
  const isNewProject = !!areaKind && v.project_id === '';
  const pt = useProjectText();
  /** An existing project, found by its code, that has no work with this tax yet: the payment adds it. */
  const [attached, setAttached] = useState<ProjectChoice | null>(null);
  const newArea = Number(attached?.project_size_m2 ?? added.size_m2) || 0;
  const newTax = isNewProject && rates ? calculateTax(newArea, rates) : null;
  const newTaxDue = newTax?.tax ?? 0;
  useEffect(() => {
    if (isNewProject) setV((old) => ({ ...old, currency: 'IQD', amount: newTaxDue > 0 ? plain(newTaxDue) : '' }));
  }, [isNewProject, newTaxDue]);
  /** The engineer yearly fee: paid by years, priced by rank. */
  const isYearly = v.payer === 'engineer' && type?.system_key === 'engineer_yearly';
  const fees = useEngineerFees(isYearly ? v.engineer?.id : null);
  // Open years: unpaid, next year in advance, or paid in part (priced at what is left).
  const openYears = (fees.data?.years ?? []).filter((y) => y.state === 'unpaid' || y.state === 'upcoming' || y.state === 'part')
    .map((y) => (y.state === 'part' ? { ...y, fee: y.left ?? y.fee } : y)).sort((a, b) => a.year - b.year);
  const [partPay, setPartPay] = useState(false);
  /** Years saved as exempt (not a payment), with the reason. */
  const [exempt, setExempt] = useState<number[]>([]);
  const [reason, setReason] = useState('');
  const exemptOnly = isYearly && exempt.length > 0 && v.years.length === 0;
  const yearsTotal = v.years.reduce((total, y) => total + Number(openYears.find((o) => o.year === y)?.fee ?? 0), 0);
  /** The yearly renewal (the old type 1): always for a subscription year, opened with the payment when missing. */
  const isRenewal = v.payer === 'bureau' && (type?.system_key === 'bureau_renewal' || type?.legacy_id === 1);
  const noEngineerTypes = v.payer === 'engineer' && !types.some(typeFilter);

  // A bureau payment type that isn't for a project: the bureau's subscription years.
  const subs = useQuery({
    queryKey: ['bureau', v.bureau?.id, 'subscriptions'],
    queryFn: () => api.get<Single<Subscription[]>>(`/bureaus/${v.bureau!.id}/subscriptions`).then((r) => r.data),
    enabled: v.payer === 'bureau' && !!v.bureau && isRenewal,
  });
  // A year that isn't opened yet is priced from the price table (bureau type and number of fields).
  const bureauInfo = useQuery({
    queryKey: ['bureau', v.bureau?.id],
    queryFn: () => api.get<Single<Bureau>>(`/bureaus/${v.bureau!.id}`).then((r) => r.data),
    enabled: v.payer === 'bureau' && !!v.bureau && isRenewal,
  });
  const prices = usePrices();
  const tablePrice = priceFor(prices.data, bureauInfo.data?.type_id, bureauInfo.data?.fields.length ?? 0);
  const projects = useQuery({
    queryKey: ['payment-projects', v.bureau?.id, taxKind],
    queryFn: () => api.get<Single<ProjectChoice[]>>('/payments/projects', { bureau_id: v.bureau!.id, tax_kind: taxKind ?? undefined }).then((r) => r.data),
    enabled: v.payer === 'bureau' && !!v.bureau && isProject,
  });
  const last = useQuery({
    queryKey: ['engineer', v.engineer?.id, 'payments', 'last', v.type_id],
    queryFn: () => api.get<Page<Payment>>(`/engineers/${v.engineer!.id}/payments`, { 'filter[type_id]': v.type_id, voided: false, per_page: 1, sort: '-paid_on' }).then((r) => r.data[0] ?? null),
    enabled: v.payer === 'engineer' && !!v.engineer && !!type && !isYearly,
  });

  // Opened with years (from the engineer's yearly fees): start on the yearly fee type.
  const yearlyType = types.find((e) => e.is_active && e.system_key === 'engineer_yearly');
  useEffect(() => {
    if (preset.years?.length && yearlyType && !v.type_id) set('type_id', String(yearlyType.id));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [yearlyType]);

  // Yearly fee: the amount is the sum of the chosen years' fees, in IQD. Years
  // that are no longer open (paid meanwhile) drop out; with none chosen, start
  // on every unpaid year. An engineer who matches the exemption rule starts with
  // the unpaid years ticked Exempt instead (staff may untick them).
  const feesReady = fees.data;
  useEffect(() => {
    if (!isYearly || !feesReady) return;
    const suggest = canExempt && !!feesReady.exempt_suggested;
    const exempted = suggest ? feesReady.unpaid_years : [];
    setExempt(exempted);
    if (suggest) setReason(t('feeExemptReasonDefault').replace('{n}', String(feesReady.unpaid_years.length)));
    setV((old) => {
      const open = new Map(openYears.map((y) => [y.year, y]));
      const payable = (y: number) => !!open.get(y)?.fee && !exempted.includes(y);
      let years = old.years.filter(payable);
      if (years.length === 0 && !suggest) years = feesReady.unpaid_years.filter(payable);
      const sum = years.reduce((total, y) => total + Number(open.get(y)?.fee ?? 0), 0);
      return { ...old, years, currency: 'IQD', amount: sum > 0 ? plain(sum) : '' };
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isYearly, feesReady]);
  const pickYears = (years: number[]) => setV((old) => {
    const sum = years.reduce((total, y) => total + Number(openYears.find((o) => o.year === y)?.fee ?? 0), 0);
    return { ...old, years, amount: partPay && old.amount ? old.amount : sum > 0 ? plain(sum) : '' };
  });
  const toggleYear = (year: number) => {
    if (v.years.includes(year)) return pickYears(v.years.filter((y) => y !== year));
    setExempt((ex) => ex.filter((y) => y !== year));
    pickYears([...v.years, year].sort());
  };
  // A year is either paid or exempt: ticking Exempt takes it off the payment.
  const toggleExempt = (year: number) => {
    if (exempt.includes(year)) return setExempt(exempt.filter((y) => y !== year));
    setExempt([...exempt, year].sort());
    if (v.years.includes(year)) pickYears(v.years.filter((y) => y !== year));
    setErrors((e) => ({ ...e, years: '' }));
  };

  // Opened for a renewal year: start on the renewal type.
  const renewalType = types.find((e) => e.is_active && e.applies_to === 'bureau' && (e.system_key === 'bureau_renewal' || e.legacy_id === 1));
  useEffect(() => {
    if (preset.renewalYear && renewalType && !v.type_id) set('type_id', String(renewalType.id));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [renewalType]);

  // Opened for a set type (a letter fee): start on it with the amount.
  const keyType = preset.systemKey ? types.find((e) => e.is_active && e.system_key === preset.systemKey) : undefined;
  useEffect(() => {
    if (!keyType || v.type_id) return;
    setV((old) => ({ ...old, type_id: String(keyType.id), amount: preset.amount ? plain(preset.amount) : old.amount, currency: 'IQD', note: preset.note ?? old.note }));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [keyType]);

  // Opened from a project without its tax type (above): start on a project type.
  const projectType = keyType ? undefined : types.find((e) => e.is_active && e.applies_to === 'project' && (!e.system_key || e.system_key === 'tax_supervision'));
  useEffect(() => {
    if (preset.projectId && projectType && !v.type_id) set('type_id', String(projectType.id));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [projectType]);

  const sub = isRenewal ? subs.data?.find((s) => s.year === Number(v.for_year)) ?? null : null;
  /** Renewal for a year the bureau doesn't have yet: it opens with this payment. */
  const opensYear = isRenewal && !!subs.data && !sub;
  const project = projects.data?.find((p) => String(p.id) === v.project_id) ?? null;
  /** The most an area tax payment may be: what is left of the tax. */
  const taxLeft = isNewProject ? newTaxDue : project?.remaining ? Number(project.remaining) : Infinity;
  // A saved record keeps its own prices (or was typed by hand), so its table is shown only when today's prices give the same tax.
  const areaSaved = areaKind && project?.size_m2 && rates && calculateTax(Number(project.size_m2), rates).tax === Number(project.tax) ? Number(project.size_m2) : 0;
  const areaShown = isNewProject ? newArea : areaSaved;

  // Renewal: start on the oldest year that still has something to pay, else this year
  // (unless the dialog was opened for a year).
  const subsReady = subs.data;
  // Years on hold, and years after a closed bureau's last one, have no fee to pay.
  const account = useAccount(isRenewal ? v.bureau?.id : null).data?.row;
  const lastYear = account?.periods.find((p) => p.kind === 'closed')?.last_year ?? Infinity;
  const noFee = (y: number) => { const state = account?.years.find((x) => x.year === y)?.state; return state !== 'paid' && state !== 'partly_paid' && (!!account?.hold_years.includes(y) || y > lastYear); };
  useEffect(() => {
    if (!subsReady || !isRenewal || preset.renewalYear) return;
    const open = [...subsReady].sort((a, b) => a.year - b.year).find((s) => Number(s.remaining) > 0 && !noFee(s.year));
    set('for_year', String(open?.year ?? account?.years.find(owes)?.year ?? THIS_YEAR));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [subsReady, isRenewal, account]);

  // The renewal year sets the currency and starts the amount on what is left
  // (any amount may be paid: the year is partly paid until its price is reached).
  useEffect(() => {
    if (!sub) return;
    setV((old) => ({ ...old, currency: sub.currency, installment_no: '', year_amount: '', amount: Number(sub.remaining) > 0 ? plain(sub.remaining) : '' }));
  }, [sub]);
  // A year not opened yet starts on its price-table price.
  useEffect(() => {
    if (!opensYear) return;
    setV((old) => ({
      ...old, installment_no: '',
      year_amount: tablePrice ? plain(tablePrice.yearly_amount) : old.year_amount,
      currency: tablePrice?.currency ?? old.currency,
      amount: tablePrice ? plain(tablePrice.yearly_amount) : old.amount,
    }));
  }, [opensYear, tablePrice, v.for_year]);

  // The chosen project sets the currency and what is still owed.
  useEffect(() => {
    if (!project) return;
    setV((old) => ({ ...old, currency: project.currency, amount: project.remaining && Number(project.remaining) > 0 ? plain(project.remaining) : old.amount }));
  }, [project]);

  /** Takes the project with this code (typed, scanned, or from the similar ones): its bureau and what is left of this tax. */
  const [code, setCode] = useState('');
  const findProject = async (text: string) => {
    const wanted = projectCodeIn(text, true) ?? text.trim();
    if (wanted === '') return;
    try {
      const rows = (await api.get<Single<ProjectChoice[]>>('/payments/projects', { code: wanted })).data;
      if (rows.length === 0) return setErrors((e) => ({ ...e, code: pt('notFound') }));
      const row = rows.find((x) => x.tax_kind === taxKind);
      setErrors({});
      setCode(rows[0].code);
      if (row?.bureau) {
        if (v.bureau && v.bureau.id !== row.bureau.id) toast(`${pt('otherBureau')} ${row.bureau.keu_id} · ${row.bureau.name}`);
        setAttached(null);
        setV((old) => ({ ...old, bureau: row.bureau, project_id: String(row.id) }));
      } else if (areaKind) {
        setAttached(rows[0]);
        set('project_id', '');
      } else setErrors({ code: pt('noSupervision') });
    } catch (e) {
      toast(e instanceof ApiError ? e.message : t('error'), 'bad');
    }
  };

  const switchPayer = (payer: Values['payer']) => setV((old) => ({ ...old, payer, type_id: '', subscription_id: '', installment_no: '', project_id: '' }));

  const save = async () => {
    const e: Record<string, string> = {};
    if (v.payer === 'engineer' && !v.engineer) e.engineer = t('payRequired');
    if (v.payer === 'bureau' && !v.bureau) e.bureau = t('payRequired');
    if (!v.type_id) e.type_id = t('payRequired');
    if (isProject && !v.project_id && !areaKind) e.project_id = t('payRequired');
    if (isNewProject && attached) {
      if (newArea <= 0) e['new_project.size_m2'] = pt('needArea');
    } else if (isNewProject) {
      if (added.name.trim() === '') e['new_project.name'] = t('payRequired');
      if (added.owner_name.trim() === '') e['new_project.owner_name'] = t('payRequired');
      if (!(Number(added.size_m2) > 0)) e['new_project.size_m2'] = t('payRequired');
    }
    if (areaKind && amountNumber(v.amount) > taxLeft) e.amount = w('tooMuch');
    if (isYearly && v.years.length === 0 && exempt.length === 0) e.years = t('feeChooseYears');
    if (isYearly && exempt.length > 0 && reason.trim() === '') e.reason = t('payRequired');
    if (!exemptOnly) {
      if (opensYear && !(amountNumber(v.year_amount) > 0)) e.year_amount = t('payRequired');
      if (!(amountNumber(v.amount) > 0)) e.amount = t('payRequired');
      if (v.receipt_no.trim() === '') e.receipt_no = t('payRequired');
      if (!/^\d{4}-\d{2}-\d{2}$/.test(v.paid_on)) e.paid_on = 'YYYY-MM-DD';
    }
    if (Object.values(e).some(Boolean)) return setErrors(e);

    const body = {
      engineer_id: v.payer === 'engineer' ? v.engineer!.id : null,
      bureau_id: v.payer === 'bureau' ? v.bureau!.id : null,
      type_id: Number(v.type_id),
      subscription_id: sub ? sub.id : null,
      installment_no: null,
      ...(opensYear ? { year_amount: amountNumber(v.year_amount) } : {}),
      project_id: isProject && v.project_id ? Number(v.project_id) : null,
      ...(isNewProject ? { new_project: attached ? { project_id: attached.id, size_m2: newArea, tax: newTaxDue } : { name: added.name.trim(), owner_name: added.owner_name.trim(), size_m2: Number(added.size_m2), tax: newTaxDue } } : {}),
      for_year: isProject ? Number(v.paid_on.slice(0, 4)) : isYearly ? v.years[0] : Number(v.for_year),
      ...(isYearly ? { years: v.years, ...(partPay ? { part: true } : {}) } : {}),
      amount: amountNumber(v.amount),
      currency: v.currency,
      receipt_no: v.receipt_no.trim(),
      paid_on: v.paid_on,
      paid_by_name: v.paid_by_name.trim() || null,
      note: v.note.trim() || null,
    };
    setBusy(true);
    try {
      // Exempt years first (saved as exemptions, not money); then the payment, if any.
      if (isYearly && exempt.length > 0) {
        await api.post(`/engineers/${v.engineer!.id}/fees/exempt`, { years: exempt, reason: reason.trim() });
        setExempt([]);
        if (exemptOnly) {
          toast(t('feeExemptSaved'));
          void queryClient.invalidateQueries();
          onClose();
          return;
        }
      }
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
          const field = key.startsWith('years') || key === 'reason' ? 'years' : key === 'engineer_id' ? (v.payer === 'engineer' ? 'engineer' : 'bureau') : key === 'bureau_id' ? 'bureau' : key === 'subscription_id' ? 'for_year' : key;
          map[field] = key === 'receipt_no' && /already used/i.test(message) ? t('payDuplicate') : message;
        }
        // The project it would be added to: the message belongs to the project field.
        const attach = map['new_project.project_id'] ?? map.new_project;
        if (attach) map.code = projectMessage(attach, pt);
        if (map.bureau) map.bureau = projectMessage(map.bureau, pt);
        if (map['new_project.tax']) {
          // The Super Admin changed the prices while this form was open: show the new amount.
          map.amount = w('ratesChanged');
          void queryClient.invalidateQueries({ queryKey: ['area-tax-rates'] });
        }
        setErrors(map);
        if (map.receipt_no || map['new_project.tax']) idempotency.current = crypto.randomUUID();
      } else {
        toast(err instanceof ApiError ? err.message : t('error'), 'bad');
      }
    } finally {
      setBusy(false);
    }
  };

  const years = Array.from({ length: 8 }, (_, i) => THIS_YEAR + 1 - i);
  const box = (content: ReactNode) => <div className="pay-box">{content}</div>;
  const lockedCurrency = !!areaKind || !!sub || !!project || isYearly;
  // Renewal: the year's price, what was paid, and where this payment leaves it.
  const yearPrice = sub ? Number(sub.amount_due) : opensYear ? amountNumber(v.year_amount) : 0;
  const paidBefore = sub ? Number(sub.paid) : 0;
  const afterThis = Math.max(0, yearPrice - paidBefore - (amountNumber(v.amount) || 0));
  const renewalYears = Array.from(new Set([...years, ...(subs.data ?? []).map((s) => s.year)])).filter((y) => !noFee(y)).sort((a, b) => b - a);
  const yearLabel = (y: number) => {
    const s = subs.data?.find((x) => x.year === y);
    if (!s) return `${y} — ${t('payYearNotOpen')}`;
    if (Number(s.remaining) <= 0) return `${y} — ${t('subPaid')}`;
    return `${y} — ${t('payRemaining')}: ${number(Number(s.remaining))} ${s.currency}`;
  };
  const payerOptions = [
    { value: 'engineer' as const, label: <><Icon name="user" size={15} />{t('engineer')}</>, disabled: !canEngineer },
    { value: 'bureau' as const, label: <><Icon name="building" size={15} />{t('bureau')}</>, disabled: !canBureau },
  ];

  // The summary panel: what this payment will record.
  const payerName = v.payer === 'engineer' ? v.engineer?.ref.full_name : v.bureau?.name;
  const payerNo = v.payer === 'engineer' ? v.engineer?.ref.keu_id : v.bureau?.keu_id;
  const typeName = type ? lookups.label('payment-types', type.id) : null;
  const amountNow = amountNumber(v.amount) || 0;
  const group = (title: string, icon: Parameters<typeof Icon>[0]['name'], content: ReactNode, extra?: ReactNode) => (
    <section className="payf-group">
      <header><Icon name={icon} size={15} /><span className="grow">{title}</span>{extra}</header>
      <div className="form-grid cols-2">{content}</div>
    </section>
  );

  return (
    <Dialog
      title={t('payNew')} subtitle={t('payNewSub')} icon="money" iconTone="green" width={1060} height={760} bare closeOnOverlay={false} onClose={onClose}
      onKeyDown={(e) => { if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') { e.preventDefault(); void save(); } }}
      footer={
        <>
          {!exemptOnly && <Checkbox label={t('payPrintAfter')} checked={printAfter} onValue={setPrintAfter} />}
          <span className="grow" />
          <Button onClick={onClose}>{t('cancel')}</Button>
          <Button variant="primary" icon="save" busy={busy} shortcut="Ctrl+Enter" onClick={() => void save()}>{exemptOnly ? t('feeSaveExempt') : t('save')}</Button>
        </>
      }
    >
      <div className="payf">
        <div className="payf-main">
          {group(t('payPayer'), v.payer === 'engineer' ? 'user' : 'building', <>
            <Field label={t('pfPayerKind')}>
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
          </>)}

          {group(t('pfWhat'), 'money', <>
            <LookupPicker label={t('payType')} type="payment-types" required value={v.type_id} filter={typeFilter} error={errors.type_id}
              onValue={(id) => { setAttached(null); setCode(''); setV((old) => {
                // A type with a default amount fills it in; subscriptions and projects then set their own.
                const chosen = types.find((e) => String(e.id) === id);
                const fill = chosen?.default_amount && id !== old.type_id ? { amount: plain(chosen.default_amount), currency: chosen.default_currency ?? old.currency } : {};
                return { ...old, ...fill, type_id: id, subscription_id: '', installment_no: '', project_id: id === old.type_id ? old.project_id : '' };
              }); }} />
            {isProject ? (
              <SelectField label={t('project')} required value={v.project_id} error={errors.project_id} placeholder={areaKind ? w('newProject') : t('payChooseProject')} disabled={!v.bureau}
                onValue={(id) => { set('project_id', id); setAttached(null); setCode(''); }}
                options={(projects.data ?? []).map((p) => ({ value: String(p.id), label: p.remaining !== null ? `\u2066${p.code}\u2069 · \u2068${p.name}\u2069 — ${t('payRemaining')}: ${number(Number(p.remaining))} ${p.currency}` : `\u2066${p.code}\u2069 · \u2068${p.name}\u2069` }))} />
            ) : isRenewal ? (
              <SelectField label={t('payRenewalYear')} required value={v.for_year} error={errors.for_year} disabled={!v.bureau}
                onValue={(y) => setV((old) => ({ ...old, for_year: y, year_amount: '' }))}
                options={renewalYears.map((y) => ({ value: String(y), label: yearLabel(y) }))} />
            ) : isYearly ? (
              <div />
            ) : (
              <SelectField label={t('forYear')} value={v.for_year} onValue={(y) => set('for_year', y)} options={years.map((y) => ({ value: String(y), label: String(y) }))} />
            )}
            {isProject && (
              <Field label={pt('findCode')} error={errors.code} className="span-2">
                {(id) => (
                  <div className="row" style={{ gap: 8 }}>
                    <input id={id} dir={code ? 'ltr' : undefined} className={`input ${errors.code ? 'invalid' : ''}`} maxLength={200} placeholder={pt('findCodeHint')} value={code}
                      onChange={(e) => { setCode(e.target.value); setErrors((old) => ({ ...old, code: '' })); }}
                      onKeyDown={(e) => { if (e.key === 'Enter' && !e.ctrlKey) { e.preventDefault(); void findProject(code); } }} />
                    <Button icon="search" onClick={() => void findProject(code)}>{pt('find')}</Button>
                  </div>
                )}
              </Field>
            )}
            {isNewProject && attached && (
              <div className="span-2 col" style={{ gap: 6 }}>
                <div className="owner-card" style={{ padding: '10px 14px' }}>
                  <Icon name="project" size={18} />
                  <span className="col grow" style={{ gap: 2, minWidth: 0 }}>
                    <span><Code c={attached.code} /> <b>{attached.name}</b> · {attached.owner_name}</span>
                    <span className="muted small">{pt('addsWork')}: {pt(areaKind!)}{newArea > 0 && <> · <span className="ltr">{number(newArea)}</span> {w('sqm')}</>}</span>
                  </span>
                  <Button size="sm" icon="x" aria-label={t('clear')} title={t('clear')} onClick={() => { setAttached(null); setCode(''); }} />
                </div>
                {attached.project_size_m2 === null && <AreaInput value={added.size_m2} error={errors['new_project.size_m2']} onValue={(size_m2) => setNew({ size_m2 })} />}
              </div>
            )}
            {isNewProject && !attached && <>
              {v.bureau && projects.data?.some((p) => Number(p.remaining) > 0) && <div className="span-2">{box(<><Icon name="info" size={15} className="c-amber" /><span className="grow">{w('unpaidFirst')}</span></>)}</div>}
              <TextField label={t('projectName')} required maxLength={200} value={added.name} error={errors['new_project.name']} onValue={(name) => setNew({ name })} />
              <TextField label={t('projectOwner')} required maxLength={200} value={added.owner_name} error={errors['new_project.owner_name']} onValue={(owner_name) => setNew({ owner_name })} />
              <AreaInput id="pay-area" value={added.size_m2} error={errors['new_project.size_m2']} onValue={(size_m2) => setNew({ size_m2 })} />
              <div className="span-2"><Similar values={added} path="/payments/similar-projects" action={pt('useThis')} onOpen={(x) => void findProject(x.code)} /></div>
            </>}
            {rates && areaShown > 0 && <div className="tx-frame span-2"><TaxBreakdown area={areaShown} rates={rates} short /></div>}
            {isYearly && v.engineer && (
              <Field label={t('feeYearsLabel')} required error={errors.years} className="span-2">
                {() => (
                  <div className="col" style={{ gap: 6 }}>
                    {fees.isLoading && <span className="muted small">…</span>}
                    {fees.data && openYears.length === 0 && box(<span>{t('feeNoOpenYears')}</span>)}
                    {fees.data && openYears.some((y) => !y.rank_id) && box(<>
                      <span className="c-red grow">{t('feeNoRank')}</span>
                      {can('engineers.edit') && v.engineer && <Button size="sm" icon="edit" onClick={() => openEngineer(v.engineer!.id, 'education')}>{t('feeEditEngineer')}</Button>}
                    </>)}
                    {fees.data && openYears.some((y) => y.rank_id && !y.fee) && box(<span className="c-red grow">{t('feeNoRankPrice')}</span>)}
                    {canExempt && fees.data?.exempt_suggested && <div className="payf-note"><Icon name="info" size={15} /><span>{t('feeExemptRule').replace('{n}', String(fees.data.unpaid_years.length))}</span></div>}
                    {openYears.length > 0 && (
                      <div className="payf-years-wrap"><table className="payf-years">
                        <thead>
                          <tr>
                            <th style={{ width: 54 }}>{t('pfPay')}</th>
                            <th style={{ width: 80 }}>{t('feeYear')}</th>
                            <th>{t('feeRankOn')}</th>
                            <th className="num">{t('feeFee')}</th>
                            {canExempt && <th style={{ width: 110 }}>{t('feeExemptTick')}</th>}
                          </tr>
                        </thead>
                        <tbody>
                          {openYears.map((y) => {
                            const on = v.years.includes(y.year);
                            const ex = exempt.includes(y.year);
                            return (
                              <tr key={y.year} className={on ? 'on' : ex ? 'ex' : undefined}>
                                <td><input type="checkbox" aria-label={`${t('pfPay')} ${y.year}`} checked={on} disabled={!y.fee} onChange={() => toggleYear(y.year)} /></td>
                                <td><b className="ltr">{y.year}</b></td>
                                <td>
                                  <span className="muted">{y.rank_id ? lookups.label('engineer-ranks', y.rank_id) : '—'}</span>
                                  {y.state === 'upcoming' && <span className="chip info" style={{ marginInlineStart: 8 }}>{t('feeInAdvance')}</span>}
                                  {y.state === 'part' && <span className="chip warn" style={{ marginInlineStart: 8 }}>{t('feeInPart').replace('{left}', money(y.left ?? '0', 'IQD'))}</span>}
                                </td>
                                <td className="num"><b className={`ltr${ex ? ' struck' : ''}`}>{y.fee ? money(y.fee, 'IQD') : t('feeNoPrice')}</b></td>
                                {canExempt && <td>{y.state === 'unpaid' && (
                                  <label className="check small"><input type="checkbox" checked={ex} onChange={() => toggleExempt(y.year)} /><span className={ex ? 'c-amber' : 'muted'}>{t('feeExemptTick')}</span></label>
                                )}</td>}
                              </tr>
                            );
                          })}
                        </tbody>
                      </table></div>
                    )}
                  </div>
                )}
              </Field>
            )}
            {isYearly && exempt.length > 0 && (
              <TextField label={`${t('feeExemptReason')} · ${t('feeExemptYears').replace('{n}', String(exempt.length))}`} required fieldClass="span-2" value={reason} error={errors.reason} maxLength={500}
                onValue={(x) => { setReason(x); setErrors((e) => ({ ...e, reason: '' })); }} />
            )}
            {noEngineerTypes && <div className="span-2">{box(<>
              <span className="c-red grow">{t('payNoEngineerTypes')}</span>
              {canManageTypes && <Button size="sm" icon="plus" onClick={paymentTypes}>{t('payAddTypes')}</Button>}
            </>)}</div>}
            {isRenewal && v.bureau && opensYear && <div className="span-2">{box(<>
              <Icon name="calendar" size={15} className="c-amber" />
              <span className="grow">{t('payOpensYear')}{tablePrice ? '' : ` ${t('payNoTablePrice')}`}</span>
            </>)}</div>}
            {opensYear && (
              <TextField label={t('payYearPrice')} required ltr className="amount-input" value={v.year_amount} error={errors.year_amount} inputMode="decimal"
                hint={tablePrice ? t('payYearPriceHint') : t('payNoTablePrice')} onValue={(x) => set('year_amount', formatAmount(x))} />
            )}
            {isProject && !areaKind && v.bureau && projects.data?.length === 0 && <div className="span-2">{box(<span className="muted">{t('payNoProjects')}</span>)}</div>}
            {v.payer === 'engineer' && v.engineer && type && !isYearly && last.isSuccess && (
              <Field label={t('payLast')} className="span-2">
                {() => box(last.data
                  ? <span>{last.data.for_year ?? ''} · {t('payColReceipt')} <span className="ltr">{last.data.receipt_no ?? '—'}</span> · <span className="ltr">{last.data.paid_on}</span> · <b className="ltr">{money(last.data.amount, last.data.currency)}</b></span>
                  : <span className="muted">{t('payNoneYet')}</span>)}
              </Field>
            )}
          </>)}

          {exemptOnly ? (
            <div className="payf-note ok"><Icon name="check" size={15} /><span>{t('feeExemptOnly')}</span></div>
          ) : group(t('pfReceipt'), 'receipt', <>
            <TextField label={t('payReceiptNo')} required ltr value={v.receipt_no} error={errors.receipt_no} hint={t('payReceiptHint')} inputMode="numeric" maxLength={50}
              onValue={(x) => set('receipt_no', x)} />
            <DateField label={t('paidOn')} required value={v.paid_on} error={errors.paid_on} onValue={(x) => set('paid_on', x)} />
            <TextField label={t('amount')} required ltr className="amount-input" value={v.amount} error={errors.amount} inputMode="decimal"
              readOnly={isYearly && !partPay} hint={isYearly ? (partPay ? t('feePayPartHint') : t('feeYearsTotal')) : areaKind ? w('partAllowed') : isRenewal ? t('payAnyAmount') : undefined} onValue={(x) => set('amount', formatAmount(x))} />
            <Field label={t('currency')} hint={sub ? t('paySameCurrency') : project ? t('paySameCurrencyProject') : undefined}>
              {() => (
                <div className="seg" role="radiogroup" aria-label={t('currency')}>
                  {(['IQD', 'USD'] as const).map((c) => (
                    <button key={c} type="button" role="radio" aria-checked={v.currency === c} className={v.currency === c ? 'on' : ''} disabled={lockedCurrency} onClick={() => set('currency', c)}>{c}</button>
                  ))}
                </div>
              )}
            </Field>
            {isYearly && v.years.length > 0 && (
              <div className="span-2 row" style={{ gap: 10, marginTop: -4 }}>
                <Checkbox label={t('feePayPart')} checked={partPay} onValue={(on) => { setPartPay(on); if (!on) set('amount', yearsTotal > 0 ? plain(yearsTotal) : ''); }} />
                {partPay && amountNow > 0 && amountNow < yearsTotal && (
                  <span className="small c-amber">{t('feeLeft')}: <b className="ltr">{money(String(yearsTotal - amountNow), 'IQD')}</b></span>
                )}
              </div>
            )}
            <TextField label={t('payHandedBy')} value={v.paid_by_name} placeholder={t('payOptional')} maxLength={200} onValue={(x) => set('paid_by_name', x)} />
            <TextField label={t('note')} value={v.note} placeholder={t('payOptional')} maxLength={5000} error={errors.note} onValue={(x) => set('note', x)} />
          </>)}
        </div>

        <aside className="payf-side">
          <div className="payf-side-title">{t('pfSummary')}</div>
          <div className="payf-payer">
            <span className="payf-avatar"><Icon name={v.payer === 'engineer' ? 'user' : 'building'} size={20} /></span>
            {payerName ? (
              <span className="col" style={{ minWidth: 0 }}>
                <b className="payf-name">{payerName}</b>
                <span className="muted small"><bdi>{v.payer === 'engineer' ? `KEU ${payerNo}` : `${t('bureau')} ${payerNo}`}</bdi></span>
              </span>
            ) : <span className="muted">{t('pfNoPayer')}</span>}
          </div>
          <dl className="payf-lines">
            <dt>{t('payType')}</dt><dd>{typeName ?? '—'}</dd>
            {isYearly && <><dt>{t('feeYearsLabel')}</dt><dd className="ltr">{v.years.length ? v.years.join(', ') : '—'}</dd></>}
            {isYearly && exempt.length > 0 && <><dt>{t('feeExemptTick')}</dt><dd className="c-amber ltr">{exempt.join(', ')}</dd></>}
            {isRenewal && (sub || opensYear) && <>
              <dt>{t('payYearPrice')}</dt><dd className="ltr">{yearPrice > 0 ? money(yearPrice, v.currency) : '—'}</dd>
              <dt>{t('payPaid')}</dt><dd className="ltr">{money(paidBefore, v.currency)}</dd>
              <dt>{t('payAfterThis')}</dt><dd>{yearPrice > 0 && afterThis === 0 ? <b className="c-green">{t('payFullyRenewed')}</b> : <b className="ltr c-amber">{money(afterThis, v.currency)}</b>}</dd>
            </>}
            {newTax && newTax.tax > 0 && <>
              <dt>{w('areaShort')}</dt><dd><span className="ltr">{number(newArea)}</span> {w('sqm')}</dd>
              <dt>{w('price')}</dt><dd className="ltr">{money(newTax.total, 'IQD')}</dd>
              <dt>{w('due')}</dt><dd className="ltr">{money(newTax.tax, 'IQD')}</dd>
              {amountNow > 0 && amountNow < newTax.tax && <><dt>{w('left')}</dt><dd className="ltr c-amber">{money(newTax.tax - amountNow, 'IQD')}</dd></>}
            </>}
            {project && <>
              <dt>{t('taxDue')}</dt><dd className="ltr">{money(project.tax, project.currency)}</dd>
              <dt>{t('payPaid')}</dt><dd className="ltr">{money(project.paid)}</dd>
              <dt>{t('payRemaining')}</dt><dd className="ltr c-amber">{money(project.remaining, project.currency)}</dd>
            </>}
            {!exemptOnly && <><dt>{t('payReceiptNo')}</dt><dd className="ltr">{v.receipt_no.trim() || '—'}</dd></>}
            {!exemptOnly && <><dt>{t('paidOn')}</dt><dd className="ltr">{v.paid_on}</dd></>}
          </dl>
          <div className="grow" />
          <div className="payf-total">
            <span>{exemptOnly ? t('feeExemptTick') : t('pfTotal')}</span>
            <b className="ltr">{exemptOnly ? t('feeExemptYears').replace('{n}', String(exempt.length)) : amountNow > 0 ? money(amountNow, v.currency) : `0 ${v.currency}`}</b>
            {isYearly && partPay && amountNow > 0 && amountNow < yearsTotal && <span className="small">{t('feeLeft')}: <span className="ltr">{money(String(yearsTotal - amountNow), 'IQD')}</span></span>}
          </div>
        </aside>
      </div>
    </Dialog>
  );
}
