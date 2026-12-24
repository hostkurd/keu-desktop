import { useEffect, useState, type ReactNode } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { ApiError, api, type Page, type Single } from '../../lib/api';
import { useAuth } from '../../lib/auth';
import { useI18n } from '../../lib/i18n';
import { useLookups } from '../../lib/lookups';
import { fieldError } from '../../lib/errors';
import { priceFor, usePrices } from '../../lib/prices';
import { useDocs } from '../../shell/docs';
import { useProjectDialog } from '../projects/ProjectDialog';
import { Code, Money, PayChip } from '../projects/common';
import { useProjectText } from '../projects/projectText';
import { TaxKindChip } from '../projects/Taxes';
import { useTaxText } from '../projects/taxText';
import type { Bureau, BureauMember, Payment, ProjectRow, ProjectWork, Subscription } from '../../lib/types';
import { RoleCell, WorkTimeCell } from './members';
import { useMembersManager } from './MembersManager';
import { Button, Chip, Empty, SelectField, Spinner, TextArea, TextField } from '../../ui/controls';
import { DataTable, type Column } from '../../ui/DataTable';
import { Icon } from '../../ui/Icon';
import { Dialog, useToast } from '../../ui/popups';
import { useAccount } from './status/data';


/** A table inside a dialog section, with a frame. */
/** In a dialog section with `fill`, it takes the height left and the table scrolls inside it. */
export function Framed({ children, minHeight = 160 }: { children: ReactNode; minHeight?: number }) {
  return <div style={{ display: 'flex', flex: '1 1 auto', minHeight, border: '1px solid var(--line-2)', borderRadius: 8, overflow: 'hidden' }}>{children}</div>;
}

export function Bar({ children }: { children: ReactNode }) {
  return <div className="row" style={{ gap: 8, marginBottom: 10 }}>{children}</div>;
}

/* ---- Members ------------------------------------------------------------- */

export function BureauMembers({ bureauId }: { bureauId: number }) {
  const { t, number } = useI18n();
  const lookups = useLookups();
  const openManager = useMembersManager();
  const [showFormer, setShowFormer] = useState(false);
  const data = useQuery({
    queryKey: ['bureau', bureauId, 'members'],
    queryFn: () => api.get<Single<BureauMember[]>>(`/bureaus/${bureauId}/members`).then((r) => r.data),
  });
  const all = data.data ?? [];
  const current = all.filter((m) => m.current);
  const former = all.filter((m) => !m.current);
  const rows = showFormer ? all : current;
  const heads = current.filter((m) => m.is_head).length;

  const columns: Column<BureauMember>[] = [
    { key: 'keu', label: 'KEU', width: '10%', bold: true, ltr: true, render: (m) => m.engineer?.keu_id },
    { key: 'name', label: t('fullName'), width: '30%', render: (m) => m.engineer?.full_name },
    { key: 'role', label: t('role'), width: '21%', render: (m) => <RoleCell m={m} /> },
    { key: 'field', label: t('field'), width: '14%', render: (m) => lookups.label('fields', m.engineer?.field_id) },
    { key: 'work', label: t('workTime'), width: '12%', render: (m) => <WorkTimeCell id={m.work_time_id} /> },
    { key: 'from', label: t('joinedOn'), width: '13%', ltr: true, render: (m) => (m.current ? m.joined_on : <span title={t('leftOn')}>{m.left_on}</span>) },
  ];

  return (
    <>
      <Bar>
        <Button icon="users" variant="primary" onClick={() => openManager(bureauId)}>{t('manageMembers')}</Button>
        <span className="muted small">{number(current.length)} {t('currentMembers')} · {number(heads)} {t('headsOnly')}</span>
        <span className="grow" />
        {former.length > 0 && (
          <label className="row small muted" style={{ gap: 6, cursor: 'pointer' }}>
            <input type="checkbox" checked={showFormer} onChange={(e) => setShowFormer(e.target.checked)} />
            {t('showFormerMembers')} ({former.length})
          </label>
        )}
      </Bar>
      {data.isLoading ? <Spinner /> : rows.length === 0 ? <Empty>{t('noMembers')}</Empty> : (
        <Framed>
          <DataTable columns={columns} rows={rows} rowKey={(m) => m.id} label={t('members')} dim={(m) => !m.current}
            onOpen={(m) => openManager(bureauId, m.id)} />
        </Framed>
      )}
      <p className="muted small" style={{ margin: '8px 0 0', flexShrink: 0 }}>{t('membersViewOnly')}</p>
    </>
  );
}

/* ---- Subscriptions --------------------------------------------------------- */

const STATUS_CHIP: Record<Subscription['status'], { tone: 'ok' | 'warn' | 'bad'; key: 'subPaid' | 'subPartly' | 'subUnpaid' }> = {
  paid: { tone: 'ok', key: 'subPaid' }, partly_paid: { tone: 'warn', key: 'subPartly' }, unpaid: { tone: 'bad', key: 'subUnpaid' },
};

export function Stat({ label, value, sub, tone }: { label: ReactNode; value: ReactNode; sub?: ReactNode; tone?: string }) {
  return (
    <div className="card" style={{ padding: '12px 14px', display: 'flex', flexDirection: 'column', gap: 2 }}>
      <span className="muted small">{label}</span>
      <span style={{ fontSize: 19, fontWeight: 700, color: tone }}>{value}</span>
      {sub && <span className="muted small">{sub}</span>}
    </div>
  );
}

export function BureauSubscriptions({ bureauId }: { bureauId: number }) {
  const { t, number, lang } = useI18n();
  const hold = useAccount(bureauId).data?.row.hold_years ?? [];
  const { can } = useAuth();
  const [editing, setEditing] = useState<Subscription | 'new' | null>(null);
  const data = useQuery({
    queryKey: ['bureau', bureauId, 'subscriptions'],
    queryFn: () => api.get<Single<Subscription[]>>(`/bureaus/${bureauId}/subscriptions`).then((r) => r.data),
  });
  const rows = data.data ?? [];
  const latest = rows[0];
  const money = (v: string, c: string) => <span className="ltr">{number(Number(v))} {c}</span>;

  const columns: Column<Subscription>[] = [
    { key: 'year', label: t('year'), width: '10%', bold: true, render: (s) => s.year },
    { key: 'due', label: t('amountDue'), width: '18%', ltr: true, render: (s) => money(s.amount_due, s.currency) },
    { key: 'inst', label: t('installments'), width: '14%', render: (s) => (s.installments === 1 ? t('oneInstallment') : `${s.installments} × ${number(Number(s.installment_amount))}`) },
    { key: 'paid', label: t('paidAmount'), width: '18%', ltr: true, render: (s) => <span className="c-green">{money(s.paid, s.currency)}</span> },
    { key: 'rem', label: t('remaining'), width: '18%', ltr: true, bold: true, render: (s) => money(s.remaining, s.currency) },
    { key: 'st', label: t('status'), width: '12%', render: (s) => (s.status === 'unpaid' && hold.includes(s.year) ? <Chip tone="info">{lang === 'ku' ? 'هەڵپەسێردراو' : 'On hold'}</Chip> : <Chip tone={STATUS_CHIP[s.status].tone}>{t(STATUS_CHIP[s.status].key)}</Chip>) },
    { key: 'n', label: t('payments'), width: '10%', render: (s) => s.payments_count },
  ];

  return (
    <>
      {latest && (
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, minmax(0, 1fr))', gap: 12, marginBottom: 14 }}>
          <Stat label={`${t('subscription')} ${latest.year}`} value={money(latest.amount_due, latest.currency)} sub={latest.installments === 1 ? t('oneInstallment') : `${latest.installments} ${t('installmentsWord')}`} />
          <Stat label={t('paidAmount')} value={money(latest.paid, latest.currency)} tone="var(--c-green)" sub={`${latest.payments_count} ${t('paymentsWord')}`} />
          <Stat label={t('remaining')} value={money(latest.remaining, latest.currency)} sub={<Chip tone={STATUS_CHIP[latest.status].tone}>{t(STATUS_CHIP[latest.status].key)}</Chip>} />
        </div>
      )}
      <Bar>
        <Button icon="plus" onClick={() => setEditing('new')} disabled={!can('bureaus.edit')}>{t('addSubscriptionYear')}</Button>
      </Bar>
      {data.isLoading ? <Spinner /> : rows.length === 0 ? <Empty>{t('noSubscriptions')}</Empty> : (
        <Framed minHeight={120}>
          <DataTable columns={columns} rows={rows} rowKey={(s) => s.id} label={t('subscriptions')} onOpen={(s) => can('bureaus.edit') && setEditing(s)} />
        </Framed>
      )}
      {editing && <SubscriptionDialog bureauId={bureauId} sub={editing === 'new' ? null : editing} nextYear={(latest?.year ?? new Date().getFullYear() - 1) + 1} onClose={() => setEditing(null)} />}
    </>
  );
}

function SubscriptionDialog({ bureauId, sub, nextYear, onClose }: { bureauId: number; sub: Subscription | null; nextYear: number; onClose: () => void }) {
  const { t, number } = useI18n();
  const toast = useToast();
  const queryClient = useQueryClient();
  const [year, setYear] = useState(String(sub?.year ?? nextYear));
  const lookups = useLookups();
  const bureau = useQuery({
    queryKey: ['bureau', bureauId],
    queryFn: () => api.get<Single<Bureau>>(`/bureaus/${bureauId}`).then((r) => r.data),
  });
  const prices = usePrices();
  const price = priceFor(prices.data, bureau.data?.type_id, bureau.data?.fields.length ?? 0);
  const [amount, setAmount] = useState(sub ? String(Number(sub.amount_due)) : '');
  const [currency, setCurrency] = useState<string>(sub?.currency ?? 'IQD');
  useEffect(() => {
    if (!sub && price && amount === '') {
      setAmount(String(Math.round(Number(price.yearly_amount))));
      setCurrency(price.currency);
    }
  }, [sub, price, amount]);
  const [installments, setInstallments] = useState(String(sub?.installments ?? 1));
  const [note, setNote] = useState(sub?.note ?? '');
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);

  const save = async () => {
    setBusy(true);
    try {
      const body = { year: Number(year), plan_id: sub?.plan_id ?? null, amount_due: amount === '' ? null : Number(amount), currency, installments: Number(installments), note: note || null };
      if (sub) await api.put(`/bureaus/${bureauId}/subscriptions/${sub.id}`, body);
      else await api.post(`/bureaus/${bureauId}/subscriptions`, body);
      await queryClient.invalidateQueries({ queryKey: ['bureau', bureauId] });
      await queryClient.invalidateQueries({ queryKey: ['bureaus'] });
      toast(t('saved'));
      onClose();
    } catch (e) {
      if (e instanceof ApiError && e.status === 422) {
        const found: Record<string, string> = {};
        for (const key of Object.keys(e.errors)) found[key] = fieldError(e.field(key) ?? '', t);
        setErrors(found);
      } else toast(e instanceof ApiError ? e.message : t('error'), 'bad');
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog title={sub ? `${t('subscription')} ${sub.year}` : t('addSubscriptionYear')} icon="calendar" iconTone="green" width={520} closeOnOverlay={false} onClose={onClose}
      footer={<><span className="grow" /><Button onClick={onClose}>{t('cancel')}</Button><Button variant="primary" icon="check" busy={busy} onClick={() => void save()}>{t('save')}</Button></>}>
      <div className="form-grid cols-2">
        <TextField label={t('year')} required value={year} onValue={(v) => setYear(v.replace(/\D/g, '').slice(0, 4))} error={errors.year} ltr readOnly={!!sub} />
        <SelectField label={t('installments')} value={installments} onValue={setInstallments} error={errors.installments}
          options={[{ value: '1', label: t('oneInstallment') }, { value: '2', label: `2 ${t('installmentsWord')}` }, { value: '4', label: `4 ${t('installmentsWord')}` }]} />
        <TextField label={t('amountDue')} required value={amount} onValue={(v) => setAmount(v.replace(/[^\d.]/g, ''))} error={errors.amount_due} ltr />
        <SelectField label={t('currency')} value={currency} onValue={setCurrency} error={errors.currency} options={[{ value: 'IQD', label: 'IQD' }, { value: 'USD', label: 'USD' }]} />
        <div className="note-box span-2" style={{ alignItems: 'center' }}>
          <Icon name="money" size={15} />
          {bureau.data && price ? (
            <span className="grow">
              {t('tablePriceFor')} (<bdi>{lookups.label('bureau-types', bureau.data.type_id)}</bdi> · {number(Math.min(bureau.data.fields.length, 4))}{bureau.data.fields.length >= 4 ? '+' : ''} {t('fieldsWord')}):{' '}
              <b className="ltr">{number(Number(price.yearly_amount))} {price.currency}</b>
            </span>
          ) : (
            <span className="grow">{bureau.data && bureau.data.fields.length === 0 ? t('noFieldsNoPrice') : t('noTablePrice')}</span>
          )}
          {price && !sub && String(Math.round(Number(price.yearly_amount))) !== amount && (
            <Button size="sm" onClick={() => { setAmount(String(Math.round(Number(price.yearly_amount)))); setCurrency(price.currency); }}>{t('useThisPrice')}</Button>
          )}
        </div>
        <TextArea label={t('note')} value={note} onValue={setNote} fieldClass="span-2" />
      </div>
    </Dialog>
  );
}

/* ---- Projects, payments, documents ---------------------------------------- */

/** This bureau's works, one row each: a bureau can do the design and the supervision of the same project. */
export function BureauProjects({ bureauId }: { bureauId: number }) {
  const { t } = useI18n();
  const p = useProjectText();
  const { can } = useAuth();
  const openProject = useProjectDialog();
  const w = useTaxText();
  const { open } = useDocs();
  const bureau = useQuery({
    queryKey: ['bureau', bureauId],
    queryFn: () => api.get<Single<Bureau>>(`/bureaus/${bureauId}`).then((r) => r.data),
  });
  const data = useQuery({
    queryKey: ['bureau', bureauId, 'projects'],
    queryFn: () => api.get<Page<ProjectRow>>('/projects', { bureau_id: bureauId, per_page: 1000 }),
  });
  const rows = (data.data?.data ?? []).flatMap((project) => project.works.filter((work) => work.bureau.id === bureauId).map((work) => ({ project, work })));
  const ref = bureau.data ? { id: bureau.data.id, keu_id: bureau.data.keu_id, name: bureau.data.name } : undefined;
  const columns: Column<{ project: ProjectRow; work: ProjectWork }>[] = [
    { key: 'code', label: p('code'), width: '12%', render: (r) => <Code c={r.project.code} /> },
    { key: 'name', label: t('projectName'), width: '20%', render: (r) => r.project.name },
    { key: 'owner', label: t('projectOwner'), width: '17%', render: (r) => r.project.owner_name },
    { key: 'kind', label: w('kind'), width: '19%', render: (r) => <TaxKindChip kind={r.work.tax_kind} /> },
    { key: 'tax', label: w('due'), width: '18%', ltr: true, render: (r) => <Money v={r.work.tax} c={r.work.currency} /> },
    { key: 'rem', label: t('taxState'), width: '14%', render: (r) => <PayChip w={r.work} /> },
  ];
  return (
    <>
      <Bar>
        <Button icon="plus" variant="primary" disabled={!can('supervision.edit') || !ref} onClick={() => openProject('new', undefined, { bureau: ref })}>{t('newProject')}</Button>
        <span className="muted small grow">{data.data?.meta.total ?? 0} {t('projectsWord')}</span>
        <Button icon="project" onClick={() => open('/projects')}>{t('openProjectsScreen')}</Button>
      </Bar>
      {data.isLoading ? <Spinner /> : rows.length === 0 ? <Empty>{t('noProjects')}</Empty> : (
        <Framed><DataTable columns={columns} rows={rows} rowKey={(r) => r.work.id} label={t('supervisionProjects')} onOpen={(r) => openProject(r.project.id, r.work.tax_kind)} /></Framed>
      )}
    </>
  );
}

export function BureauPayments({ bureauId }: { bureauId: number }) {
  return <PaymentsList queryKey={['bureau', bureauId, 'payments']} load={() => api.get<Page<Payment>>(`/bureaus/${bureauId}/payments`, { per_page: 200 })} />;
}

/** Payments of one record (bureau, project), newest first; voided ones dimmed. */
export function PaymentsList({ queryKey, load, showYear = true, showBureau = false }: { queryKey: unknown[]; load: () => Promise<Page<Payment>>; showYear?: boolean; /** On a project: which bureau paid. */ showBureau?: boolean }) {
  const { t, number } = useI18n();
  const lookups = useLookups();
  const data = useQuery({ queryKey, queryFn: load });
  const columns: Column<Payment>[] = [
    { key: 'date', label: t('paidOn'), width: '13%', ltr: true, render: (p) => p.paid_on },
    { key: 'type', label: t('type'), width: '20%', render: (p) => lookups.label('payment-types', p.type_id) },
    ...(showBureau ? [{ key: 'bureau', label: t('bureau'), width: '24%', render: (p: Payment) => <><span className="muted ltr">{p.payer_no}</span> · {p.payer_name}</> }] : []),
    ...(showYear ? [{ key: 'year', label: t('forYear'), width: '9%', render: (p: Payment) => p.for_year }] : []),
    { key: 'amount', label: t('amount'), width: '17%', ltr: true, bold: true, render: (p) => `${number(Number(p.amount))} ${p.currency}` },
    { key: 'receipt', label: t('receiptNo'), width: '11%', ltr: true, render: (p) => p.receipt_no },
    ...(showBureau ? [] : [{ key: 'by', label: t('paidBy'), width: '18%', render: (p: Payment) => p.paid_by_name }]),
    { key: 'st', label: t('status'), width: '12%', render: (p) => (p.voided ? <Chip tone="bad">{t('voided')}</Chip> : <Chip tone="ok">{t('recorded')}</Chip>) },
  ];
  if (data.isLoading) return <Spinner />;
  const rows = data.data?.data ?? [];
  if (rows.length === 0) return <Empty>{t('noPayments')}</Empty>;
  return <Framed><DataTable columns={columns} rows={rows} rowKey={(p) => p.id} dim={(p) => p.voided} label={t('payments')} /></Framed>;
}
