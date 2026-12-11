import { useEffect, useState, type ReactNode } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { ApiError, api, inTauri, type Page, type Single } from '../../lib/api';
import { useAuth } from '../../lib/auth';
import { useI18n } from '../../lib/i18n';
import { useLookups } from '../../lib/lookups';
import { fieldError } from '../../lib/errors';
import { priceFor, usePrices } from '../../lib/prices';
import { useDocs } from '../../shell/docs';
import { useProjectDialog } from '../projects/ProjectDialog';
import { TaxChip } from '../projects/ProjectsPage';
import type { Bureau, BureauMember, DocumentRow, EngineerRef, Payment, ProjectRow, Subscription } from '../../lib/types';
import { Button, Chip, DateField, Empty, SelectField, Spinner, TextArea, TextField } from '../../ui/controls';
import { DataTable, type Column } from '../../ui/DataTable';
import { EngineerSearch } from '../../ui/SearchBoxes';
import { Icon, type IconName } from '../../ui/Icon';
import { LookupPicker } from '../../ui/LookupPicker';
import { Dialog, Menu, useMenu, useToast } from '../../ui/popups';

const today = () => new Date().toISOString().slice(0, 10);

/** A table inside a dialog section, with a frame. */
export function Framed({ children, minHeight = 200 }: { children: ReactNode; minHeight?: number }) {
  return <div style={{ display: 'flex', minHeight, maxHeight: 380, border: '1px solid var(--line-2)', borderRadius: 8, overflow: 'hidden' }}>{children}</div>;
}

export function Bar({ children }: { children: ReactNode }) {
  return <div className="row" style={{ gap: 8, marginBottom: 10 }}>{children}</div>;
}

/* ---- Members ------------------------------------------------------------- */

export function BureauMembers({ bureauId }: { bureauId: number }) {
  const { t } = useI18n();
  const { can } = useAuth();
  const lookups = useLookups();
  const menu = useMenu();
  const [showFormer, setShowFormer] = useState(false);
  const [editing, setEditing] = useState<BureauMember | 'new' | null>(null);
  const data = useQuery({
    queryKey: ['bureau', bureauId, 'members'],
    queryFn: () => api.get<Single<BureauMember[]>>(`/bureaus/${bureauId}/members`).then((r) => r.data),
  });
  const all = data.data ?? [];
  const current = all.filter((m) => m.current);
  const former = all.filter((m) => !m.current);
  const rows = showFormer ? all : current;
  const manage = can('bureaus.members');

  const columns: Column<BureauMember>[] = [
    { key: 'keu', label: 'KEU', width: '11%', bold: true, ltr: true, render: (m) => m.engineer?.keu_id },
    { key: 'name', label: t('fullName'), width: '31%', render: (m) => m.engineer?.full_name },
    { key: 'role', label: t('role'), width: '20%', render: (m) => lookups.label('bureau-member-roles', m.role_id) },
    { key: 'work', label: t('workType'), width: '14%', render: (m) => lookups.label('work-types', m.work_type_id) },
    { key: 'from', label: t('joinedOn'), width: '12%', ltr: true, render: (m) => m.joined_on },
    { key: 'to', label: t('leftOn'), width: '12%', render: (m) => (m.current ? <Chip tone="ok">{t('currentMember')}</Chip> : <span className="ltr">{m.left_on}</span>) },
  ];

  return (
    <>
      <Bar>
        <Button icon="userplus" variant="primary" onClick={() => setEditing('new')} disabled={!manage}>{t('addMember')}</Button>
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
            onOpen={(m) => manage && setEditing(m)}
            onContextMenu={(m, x, y) => menu.open({
              x, y, head: m.engineer?.full_name,
              items: [
                { label: t('openEdit'), icon: 'edit', disabled: !manage, onSelect: () => setEditing(m) },
              ],
            })} />
        </Framed>
      )}
      <Menu state={menu.state} onClose={menu.close} />
      {editing && <MemberDialog bureauId={bureauId} member={editing === 'new' ? null : editing} onClose={() => setEditing(null)} />}
    </>
  );
}

function MemberDialog({ bureauId, member, onClose }: { bureauId: number; member: BureauMember | null; onClose: () => void }) {
  const { t } = useI18n();
  const toast = useToast();
  const queryClient = useQueryClient();
  const [engineerId, setEngineerId] = useState<number | null>(member?.engineer_id ?? null);
  const [engineer, setEngineer] = useState<EngineerRef | null>(member?.engineer ?? null);
  const [role, setRole] = useState(member ? String(member.role_id) : '');
  const [work, setWork] = useState(member?.work_type_id ? String(member.work_type_id) : '');
  const [joined, setJoined] = useState(member?.joined_on ?? today());
  const [left, setLeft] = useState(member?.left_on ?? '');
  const [note, setNote] = useState(member?.note ?? '');
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const [confirmRemove, setConfirmRemove] = useState(false);

  const done = async (msg: string) => {
    await queryClient.invalidateQueries({ queryKey: ['bureau', bureauId] });
    toast(msg);
    onClose();
  };
  const save = async () => {
    setBusy(true);
    try {
      const body = { engineer_id: engineerId, role_id: role ? Number(role) : null, work_type_id: work ? Number(work) : null, joined_on: joined || null, left_on: left || null, note: note || null };
      if (member) await api.put(`/bureaus/${bureauId}/members/${member.id}`, body);
      else await api.post(`/bureaus/${bureauId}/members`, body);
      await done(t('saved'));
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
  const remove = async () => {
    try {
      await api.delete(`/bureaus/${bureauId}/members/${member!.id}`);
      await done(t('deleted'));
    } catch (e) {
      toast(e instanceof ApiError ? e.message : t('error'), 'bad');
    }
  };

  return (
    <Dialog
      title={member ? t('editMember') : t('addMember')}
      icon={member ? 'user' : 'userplus'}
      width={560}
      closeOnOverlay={false}
      onClose={onClose}
      footer={
        <>
          {member && <Button variant="danger" icon="trash" onClick={() => setConfirmRemove(true)}>{t('removeEntry')}</Button>}
          <span className="grow" />
          <Button onClick={onClose}>{t('cancel')}</Button>
          <Button variant="primary" icon="check" busy={busy} onClick={() => void save()}>{t('save')}</Button>
        </>
      }
    >
      <div className="form-grid cols-2">
        <EngineerSearch label={t('engineer')} required value={engineerId} shown={engineer} onValue={(id, ref) => { setEngineerId(id); setEngineer(ref); }} error={errors.engineer_id} fieldClass="span-2" disabled={!!member} />
        <LookupPicker label={t('role')} required type="bureau-member-roles" value={role} onValue={setRole} error={errors.role_id} />
        <LookupPicker label={t('workType')} type="work-types" value={work} onValue={setWork} error={errors.work_type_id} />
        <DateField label={t('joinedOn')} value={joined} onValue={setJoined} error={errors.joined_on} />
        <DateField label={t('leftOn')} value={left} onValue={setLeft} error={errors.left_on} />
        <TextArea label={t('note')} value={note} onValue={setNote} fieldClass="span-2" />
      </div>
      {member && <p className="muted small" style={{ margin: '10px 0 0' }}>{t('leftOnHelp')}</p>}
      {confirmRemove && (
        <Dialog title={t('removeEntry')} icon="trash" iconTone="red" width={420} onClose={() => setConfirmRemove(false)}
          footer={<><span className="grow" /><Button onClick={() => setConfirmRemove(false)}>{t('cancel')}</Button><Button variant="danger" onClick={() => void remove()}>{t('delete')}</Button></>}>
          {t('removeMemberText')}
        </Dialog>
      )}
    </Dialog>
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
  const { t, number } = useI18n();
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
    { key: 'st', label: t('status'), width: '12%', render: (s) => <Chip tone={STATUS_CHIP[s.status].tone}>{t(STATUS_CHIP[s.status].key)}</Chip> },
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

export function BureauProjects({ bureauId }: { bureauId: number }) {
  const { t, number } = useI18n();
  const { can } = useAuth();
  const lookups = useLookups();
  const openProject = useProjectDialog();
  const { open } = useDocs();
  const bureau = useQuery({
    queryKey: ['bureau', bureauId],
    queryFn: () => api.get<Single<Bureau>>(`/bureaus/${bureauId}`).then((r) => r.data),
  });
  const data = useQuery({
    queryKey: ['bureau', bureauId, 'projects'],
    queryFn: () => api.get<Page<ProjectRow>>('/projects', { 'filter[bureau_id]': bureauId, per_page: 200, sort: '-start_date' }),
  });
  const rows = data.data?.data ?? [];
  const ref = bureau.data ? { id: bureau.data.id, keu_id: bureau.data.keu_id, name: bureau.data.name } : undefined;
  const columns: Column<ProjectRow>[] = [
    { key: 'name', label: t('projectName'), width: '30%', render: (p) => p.name },
    { key: 'owner', label: t('projectOwner'), width: '18%', render: (p) => p.owner_name },
    { key: 'type', label: t('type'), width: '12%', render: (p) => lookups.label('project-types', p.type_id) },
    { key: 'date', label: t('startDate'), width: '12%', ltr: true, render: (p) => p.start_date },
    { key: 'tax', label: t('supervisionTax'), width: '16%', ltr: true, render: (p) => (p.tax === null ? '—' : `${number(Number(p.tax))} ${p.currency}`) },
    { key: 'rem', label: t('taxState'), width: '12%', render: (p) => <TaxChip p={p} /> },
  ];
  return (
    <>
      <Bar>
        <Button icon="plus" variant="primary" disabled={!can('supervision.edit') || !ref} onClick={() => openProject('new', undefined, ref)}>{t('newProject')}</Button>
        <span className="muted small grow">{data.data?.meta.total ?? 0} {t('projectsWord')}</span>
        <Button icon="project" onClick={() => open('/projects')}>{t('openProjectsScreen')}</Button>
      </Bar>
      {data.isLoading ? <Spinner /> : rows.length === 0 ? <Empty>{t('noProjects')}</Empty> : (
        <Framed><DataTable columns={columns} rows={rows} rowKey={(p) => p.id} label={t('supervisionProjects')} onOpen={(p) => openProject(p.id)} /></Framed>
      )}
    </>
  );
}

export function BureauPayments({ bureauId }: { bureauId: number }) {
  return <PaymentsList queryKey={['bureau', bureauId, 'payments']} load={() => api.get<Page<Payment>>(`/bureaus/${bureauId}/payments`, { per_page: 200 })} />;
}

/** Payments of one record (bureau, project), newest first; voided ones dimmed. */
export function PaymentsList({ queryKey, load, showYear = true }: { queryKey: unknown[]; load: () => Promise<Page<Payment>>; showYear?: boolean }) {
  const { t, number } = useI18n();
  const lookups = useLookups();
  const data = useQuery({ queryKey, queryFn: load });
  const columns: Column<Payment>[] = [
    { key: 'date', label: t('paidOn'), width: '13%', ltr: true, render: (p) => p.paid_on },
    { key: 'type', label: t('type'), width: '20%', render: (p) => lookups.label('payment-types', p.type_id) },
    ...(showYear ? [{ key: 'year', label: t('forYear'), width: '9%', render: (p: Payment) => p.for_year }] : []),
    { key: 'amount', label: t('amount'), width: '17%', ltr: true, bold: true, render: (p) => `${number(Number(p.amount))} ${p.currency}` },
    { key: 'receipt', label: t('receiptNo'), width: '11%', ltr: true, render: (p) => p.receipt_no },
    { key: 'by', label: t('paidBy'), width: '18%', render: (p) => p.paid_by_name },
    { key: 'st', label: t('status'), width: '12%', render: (p) => (p.voided ? <Chip tone="bad">{t('voided')}</Chip> : <Chip tone="ok">{t('recorded')}</Chip>) },
  ];
  if (data.isLoading) return <Spinner />;
  const rows = data.data?.data ?? [];
  if (rows.length === 0) return <Empty>{t('noPayments')}</Empty>;
  return <Framed><DataTable columns={columns} rows={rows} rowKey={(p) => p.id} dim={(p) => p.voided} label={t('payments')} /></Framed>;
}

function docIcon(d: DocumentRow): { icon: IconName; tone: string } {
  if (d.mime_type === 'application/pdf' || d.original_name.toLowerCase().endsWith('.pdf')) return { icon: 'pdf', tone: 'c-red' };
  if (d.mime_type?.startsWith('image/')) return { icon: 'camera', tone: 'c-blue' };
  return { icon: 'doc', tone: 'c-gray' };
}

export function BureauDocuments({ bureauId }: { bureauId: number }) {
  return <DocumentsGrid owner="bureau" id={bureauId} />;
}

/** The files of a bureau or project, as cards; a click opens the file through a signed link. */
export function DocumentsGrid({ owner, id }: { owner: 'bureau' | 'project'; id: number }) {
  const { t } = useI18n();
  const { can } = useAuth();
  const toast = useToast();
  const [q, setQ] = useState('');
  const data = useQuery({
    queryKey: [owner, id, 'documents'],
    queryFn: () => api.get<Page<DocumentRow>>('/documents', { [`${owner}_id`]: id, per_page: 200 }),
  });
  const all = data.data?.data ?? [];
  const rows = q ? all.filter((d) => `${d.title ?? ''} ${d.original_name} ${d.note ?? ''}`.includes(q)) : all;

  const openDoc = async (d: DocumentRow) => {
    try {
      const r = await api.get<Single<{ url: string }>>(`/documents/${d.id}/download`);
      if (inTauri) {
        const { openUrl } = await import('../../lib/open');
        await openUrl(r.data.url);
      } else window.open(r.data.url, '_blank');
    } catch (e) {
      toast(e instanceof ApiError ? e.message : t('error'), 'bad');
    }
  };

  return (
    <>
      <Bar>
        <Button icon="upload" variant="primary" disabled={!can('documents.upload')} title={t('comingNext')}>{t('uploadFiles')}</Button>
        <span className="grow" />
        <div className="search" style={{ width: 240 }}><Icon name="search" size={15} /><input className="input" value={q} onChange={(e) => setQ(e.target.value)} placeholder={t('search')} /></div>
        <span className="muted small">{data.data?.meta.total ?? 0} {t('filesWord')}</span>
      </Bar>
      {data.isLoading ? <Spinner /> : rows.length === 0 ? <Empty>{t('noDocuments')}</Empty> : (
        <div className="doc-grid">
          {rows.map((d) => {
            const ic = docIcon(d);
            return (
              <button key={d.id} type="button" className="doc-card" onDoubleClick={() => void openDoc(d)} onClick={() => void openDoc(d)} title={d.original_name}>
                <Icon name={ic.icon} size={28} className={ic.tone} />
                <span className="doc-name">{d.title || d.original_name}</span>
                <span className="muted small ltr">{d.created_at.slice(0, 10)}</span>
              </button>
            );
          })}
        </div>
      )}
    </>
  );
}
