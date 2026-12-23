import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { ApiError, api, type Page, type Single } from '../../lib/api';
import { useAuth } from '../../lib/auth';
import { useI18n, type Key } from '../../lib/i18n';
import { useLookups } from '../../lib/lookups';
import { useSettings } from '../../lib/settings';
import { LoadFailed, useConnectionFailBox } from '../../ui/connection';
import { fieldError } from '../../lib/errors';
import type { BureauRef, EngineerRef, Payment, Project, ProjectStaff } from '../../lib/types';
import { Button, Chip, DateField, Empty, Field, Segmented, SelectField, TextArea, TextField } from '../../ui/controls';
import { DataTable, type Column } from '../../ui/DataTable';
import { BureauSearch, EngineerSearch } from '../../ui/SearchBoxes';
import { Icon, type IconName } from '../../ui/Icon';
import { NavItem } from '../../ui/layout';
import { LookupPicker } from '../../ui/LookupPicker';
import { Dialog, Menu, SectionTitle, SideLayout, useMenu, useToast, MessageBox } from '../../ui/popups';
import { Bar, Framed, PaymentsList, Stat } from '../bureaus/BureauParts';
import { DocumentsSection } from '../documents/FileManager';
import { TAX_KINDS, type TaxKind } from '../../lib/areaTax';
import { usePayments } from '../payments/PaymentDialog';
import { AreaTaxSection, SameProject, TaxKindChip } from './Taxes';
import { SHORT, useTaxText } from './taxText';

/* ---- Opening the dialog from anywhere ----------------------------------- */

export type ProjectSection = 'general' | 'tax' | 'staff' | 'payments' | 'documents';
/** What a new record starts with: its tax type, the area (from the calculator), or the same project's record at another bureau. */
export type NewProject = { bureau?: BureauRef; kind?: TaxKind; area?: string; sameAs?: Project };
type Target = { id: number | 'new'; section?: ProjectSection; start?: NewProject; n: number };
type Opener = (id: number | 'new', section?: ProjectSection, start?: NewProject) => void;
const ProjectDialogContext = createContext<Opener>(() => {});

/** Lets any screen open a project: `useProjectDialog()(id, 'staff')`, or `('new', undefined, { bureau })` for a new project of that bureau. */
export function useProjectDialog() {
  return useContext(ProjectDialogContext);
}

export function ProjectDialogProvider({ children }: { children: ReactNode }) {
  const [target, setTarget] = useState<Target | null>(null);
  const open = useCallback<Opener>((id, section, start) => setTarget((t) => ({ id, section, start, n: (t?.n ?? 0) + 1 })), []);
  return (
    <ProjectDialogContext.Provider value={open}>
      {children}
      {target && <ProjectDialog key={target.n} id={target.id} first={target.section} start={target.start} onOpen={open} onClose={() => setTarget(null)} />}
    </ProjectDialogContext.Provider>
  );
}

/* ---- Form values -------------------------------------------------------- */

type Values = {
  tax_kind: TaxKind; tax_manual: boolean; tax_reason: string;
  bureau_id: number | null; bureau: BureauRef | null;
  name: string; type_id: string; status_id: string; owner_name: string; location: string; size_m2: string;
  start_date: string; end_date: string;
  project_cost: string; supervision_fee: string; fee_rate: string; tax: string; currency: string; installments: string;
  note: string;
};
const EMPTY: Values = {
  tax_kind: 'supervision', tax_manual: false, tax_reason: '',
  bureau_id: null, bureau: null, name: '', type_id: '', status_id: '1', owner_name: '', location: '', size_m2: '',
  start_date: '', end_date: '', project_cost: '', supervision_fee: '', fee_rate: '', tax: '', currency: 'IQD', installments: '1', note: '',
};
const num = (v: string | null | undefined) => (v === null || v === undefined ? '' : String(Number(v)));

function toValues(p: Project): Values {
  return {
    tax_kind: p.tax_kind, tax_manual: p.tax_reason !== null, tax_reason: p.tax_reason ?? '',
    bureau_id: p.bureau_id, bureau: p.bureau, name: p.name, type_id: p.type_id ? String(p.type_id) : '', status_id: p.status_id ? String(p.status_id) : '',
    owner_name: p.owner_name, location: p.location ?? '', size_m2: num(p.size_m2), start_date: p.start_date ?? '', end_date: p.end_date ?? '',
    project_cost: num(p.project_cost), supervision_fee: num(p.supervision_fee), fee_rate: num(p.fee_rate), tax: num(p.tax),
    currency: p.currency, installments: p.installments ? String(p.installments) : '', note: p.note ?? '',
  };
}

function toPayload(v: Values) {
  const n = (s: string) => (s === '' ? null : Number(s));
  const byArea = v.tax_kind !== 'supervision';
  return {
    tax_kind: v.tax_kind, ...(byArea ? { tax_manual: v.tax_manual, tax_reason: v.tax_manual ? v.tax_reason : null } : {}),
    bureau_id: v.bureau_id, name: v.name, type_id: n(v.type_id), status_id: n(v.status_id), owner_name: v.owner_name,
    location: v.location || null, size_m2: n(v.size_m2), start_date: v.start_date || null, end_date: v.end_date || null,
    project_cost: n(v.project_cost), supervision_fee: n(v.supervision_fee), fee_rate: n(v.fee_rate), tax: byArea && !v.tax_manual ? null : n(v.tax),
    currency: byArea ? 'IQD' : v.currency, installments: n(v.installments), note: v.note || null,
  };
}

const FORM_SECTIONS: { key: ProjectSection; label: Key; icon: IconName; hint: Key; fields: string[] }[] = [
  { key: 'general', label: 'general', icon: 'project', hint: 'projectGeneralHint', fields: ['tax_kind', 'same_as', 'bureau_id', 'name', 'type_id', 'status_id', 'owner_name', 'location', 'size_m2', 'start_date', 'end_date', 'note'] },
  { key: 'tax', label: 'supervisionTax', icon: 'money', hint: 'projectTaxHint', fields: ['project_cost', 'supervision_fee', 'fee_rate', 'tax', 'tax_reason', 'currency', 'installments'] },
];
const RECORD_SECTIONS: { key: ProjectSection; label: Key; icon: IconName; hint: Key; permission?: string }[] = [
  { key: 'staff', label: 'projectStaff', icon: 'users', hint: 'projectStaffHint' },
  { key: 'payments', label: 'payments', icon: 'money', hint: 'projectPaymentsHint', permission: 'payments.bureaus.view' },
  { key: 'documents', label: 'documents', icon: 'folder', hint: 'projectDocumentsHint', permission: 'documents.projects.view' },
];
const sectionOf = (field: string): ProjectSection => FORM_SECTIONS.find((s) => s.fields.includes(field.split('.')[0]))?.key ?? 'general';
const digits = (v: string) => v.replace(/[^\d.]/g, '');

function ProjectDialog({ id, first, start: startWith = {}, onOpen, onClose }: { id: number | 'new'; first?: ProjectSection; start?: NewProject; onOpen: Opener; onClose: () => void }) {
  const isNew = id === 'new';
  const projectId = isNew ? 0 : id;
  const { t, number } = useI18n();
  const { can } = useAuth();
  const lookups = useLookups();
  const toast = useToast();
  const [failBox, showFailBox] = useConnectionFailBox();
  const queryClient = useQueryClient();
  const mainRef = useRef<HTMLDivElement>(null);
  const editable = can('supervision.edit');
  const { confirmUnsaved } = useSettings();
  const [section, setSection] = useState<ProjectSection>(first ?? 'general');
  const [confirm, setConfirm] = useState<'close' | 'delete' | null>(null);
  const w = useTaxText();
  const payments = usePayments();
  const { sameAs } = startWith;
  const [start] = useState<Values>(() => ({
    ...EMPTY, tax_kind: startWith.kind ?? 'supervision',
    ...(startWith.bureau ? { bureau_id: startWith.bureau.id, bureau: startWith.bureau } : {}),
    ...(sameAs ? { name: sameAs.name, owner_name: sameAs.owner_name, location: sameAs.location ?? '', type_id: sameAs.type_id ? String(sameAs.type_id) : '', size_m2: num(sameAs.size_m2) } : {}),
    ...(startWith.area ? { size_m2: startWith.area } : {}),
  }));
  const [values, setValues] = useState<Values>(start);
  const [initial, setInitial] = useState<Values>(start);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState(false);

  const project = useQuery({
    queryKey: ['project', projectId],
    queryFn: () => api.get<Single<Project>>(`/projects/${projectId}`).then((r) => r.data),
    enabled: !isNew,
  });
  useEffect(() => {
    if (project.data) {
      const v = toValues(project.data);
      setValues(v);
      setInitial(v);
    }
  }, [project.data]);
  useEffect(() => { mainRef.current?.scrollTo({ top: 0 }); }, [section]);

  const dirty = useMemo(() => JSON.stringify(values) !== JSON.stringify(initial), [values, initial]);
  const set = <K extends keyof Values>(key: K) => (value: Values[K]) => {
    setValues((v) => ({ ...v, [key]: value }));
    if (errors[key]) setErrors(({ [key]: _, ...rest }) => rest);
  };
  const err = (key: string) => errors[key];
  const errorsIn = (s: ProjectSection) => Object.keys(errors).filter((k) => errors[k] && sectionOf(k) === s).length;
  const errorCount = Object.values(errors).filter(Boolean).length;
  const requestClose = () => (dirty && editable && confirmUnsaved ? setConfirm('close') : onClose());

  const save = async () => {
    if (!editable || saving) return;
    setSaving(true);
    try {
      const payload = { ...toPayload(values), ...(sameAs ? { same_as: sameAs.id } : {}) };
      const saved = isNew
        ? await api.post<Single<Project>>('/projects', payload)
        : await api.put<Single<Project>>(`/projects/${projectId}`, payload);
      await queryClient.invalidateQueries({ queryKey: ['projects'] });
      await queryClient.invalidateQueries({ queryKey: ['bureau', saved.data.bureau_id, 'projects'] });
      queryClient.setQueryData(['project', saved.data.id], saved.data);
      for (const other of saved.data.same_project) void queryClient.invalidateQueries({ queryKey: ['project', other.id] });
      toast(`${t('saved')}: ${saved.data.name}`);
      if (isNew) onOpen(saved.data.id, 'staff');
      else onClose();
    } catch (e) {
      if (e instanceof ApiError && e.status === 422) {
        const found: Record<string, string> = {};
        for (const key of Object.keys(e.errors)) found[key] = fieldError(e.field(key) ?? '', t);
        setErrors(found);
        const firstKey = Object.keys(found)[0];
        if (firstKey) setSection(sectionOf(firstKey));
        toast(t('fixErrors'), 'bad');
      } else if (!showFailBox(e, 'save', () => void save())) toast(e instanceof ApiError ? e.message : t('error'), 'bad');
    } finally {
      setSaving(false);
    }
  };

  const remove = async () => {
    try {
      await api.delete(`/projects/${projectId}`);
      await queryClient.invalidateQueries({ queryKey: ['projects'] });
      toast(t('deleted'));
      onClose();
    } catch (e) {
      setConfirm(null);
      if (!showFailBox(e, 'delete', () => void remove())) toast(e instanceof ApiError ? e.message : t('error'), 'bad');
    }
  };

  const ro = !editable;
  const loading = !isNew && project.isLoading;
  const p = project.data;
  const kind = values.tax_kind;
  const byArea = kind !== 'supervision';
  // The kind is known when the record arrives; until then the title waits.
  const kindKnown = isNew || !!p;
  const formSection = FORM_SECTIONS.find((s) => s.key === section);
  const recordSection = RECORD_SECTIONS.find((s) => s.key === section);
  const isForm = formSection !== undefined;
  const money = (v: string | null, c: string) => <span className="ltr">{v === null ? '—' : `${number(Number(v))} ${c}`}</span>;
  const taxState = p && p.tax !== null && Number(p.tax) > 0
    ? (Number(p.remaining) <= 0 ? <Chip tone="ok">{t('taxPaid')}</Chip> : Number(p.paid) > 0 ? <Chip tone="warn">{t('taxPartly')}</Chip> : <Chip tone="bad">{t('taxUnpaid')}</Chip>)
    : null;

  const subtitle = (
    <span className="row" style={{ gap: 6, flexWrap: 'wrap', marginTop: 2 }}>
      {kindKnown && <TaxKindChip kind={kind} />}
      <span>{values.bureau ? `${t('bureau')} ${values.bureau.keu_id} · ${values.bureau.name}` : t('noBureauYet')}</span>
      {(isNew || project.data) && values.status_id && <Chip tone={values.status_id === '1' ? 'ok' : 'mute'}>{lookups.label('project-statuses', Number(values.status_id))}</Chip>}
      {taxState}
      {dirty && <Chip tone="warn">{t('unsaved')}</Chip>}
      {ro && <Chip tone="info">{t('readOnly')}</Chip>}
    </span>
  );

  const footer = (
    <>
      {!isNew && !!project.data && editable && <Button variant="danger" icon="trash" onClick={() => setConfirm('delete')}>{t('delete')}</Button>}
      {errorCount > 0 && <span className="row small" style={{ color: 'var(--c-red)' }}><Icon name="alert" size={16} />{number(errorCount)} {t('errorsToFix')}</span>}
      <span className="grow" />
      {!isForm && <span className="muted small">{t('savedRightAway')}</span>}
      {isForm && p && <span className="muted small">{t('lastChange')}: <span className="ltr">{p.updated_at ?? p.created_at}</span></span>}
      <Button onClick={requestClose}>{editable && isForm ? t('cancel') : t('close')}</Button>
      {editable && isForm && <Button variant="primary" icon="check" shortcut="Ctrl+S" busy={saving} disabled={loading || !dirty} onClick={() => void save()}>{t('save')}</Button>}
    </>
  );

  return (
    <Dialog
      title={values.name || (isNew ? `${w('newRecord')}: ${w(kind)}` : t('project'))}
      subtitle={subtitle}
      icon="project"
      iconTone="amber"
      width={1000}
      height={740}
      bare
      closeOnOverlay={false}
      onKeyDown={(e) => { if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') { e.preventDefault(); void save(); } }}
      onClose={requestClose}
      footer={footer}
    >
      <SideLayout
        mainRef={mainRef}
        fill={!!recordSection && !loading}
        nav={
          <>
            {FORM_SECTIONS.map((s) => {
              const n = errorsIn(s.key);
              return <NavItem key={s.key} icon={s.icon} label={s.key === 'tax' ? (kindKnown ? w(kind) : t('taxDue')) : t(s.label)} active={section === s.key} onClick={() => setSection(s.key)} count={n > 0 ? <Chip tone="bad">{n}</Chip> : undefined} />;
            })}
            {!isNew && (
              <>
                <div className="nav-sep" />
                {RECORD_SECTIONS.filter((s) => !s.permission || can(s.permission)).map((s) => (
                  <NavItem key={s.key} icon={s.icon} label={t(s.label)} active={section === s.key} onClick={() => setSection(s.key)}
                    count={s.key === 'staff' && p ? <span className="muted small">{p.staff.length}</span> : s.key === 'payments' && p ? <span className="muted small">{p.payments_count}</span> : undefined} />
                ))}
              </>
            )}
          </>
        }
      >
        {/* Only when there is nothing to show: a failed refresh of a loaded record keeps the form usable. */}
        {project.error && !project.data && <LoadFailed error={project.error} onRetry={() => void project.refetch()} onClose={onClose} />}
        {loading && <div className="form-loading" role="status"><span className="spinner" style={{ width: 14, height: 14 }} />{t('loading')}</div>}
        {/* The form shows at once, locked, and fills in when the record arrives (Khalat, 2026-12-15). */}
        <fieldset className="form-fieldset" disabled={loading || (!!project.error && !project.data)}>
        {recordSection ? (
          <>
            <SectionTitle icon={recordSection.icon} title={t(recordSection.label)} hint={t(recordSection.hint)} />
            {section === 'staff' && p && <ProjectStaffList project={p} />}
            {section === 'payments' && (
              <PaymentsList queryKey={['project', projectId, 'payments']} showYear={false}
                load={() => api.get<Page<Payment>>('/payments', { payer: 'bureau', 'filter[project_id]': projectId, per_page: 200, sort: '-paid_on' })} />
            )}
            {section === 'documents' && p && <DocumentsSection owner={{ owner: 'project', id: projectId, name: p.name, no: projectId }} />}
          </>
        ) : (
          <>
            {formSection && <SectionTitle icon={formSection.icon} title={formSection.key === 'tax' ? (kindKnown ? w(kind) : t('taxDue')) : t(formSection.label)} hint={formSection.key === 'tax' && (byArea || !kindKnown) ? undefined : t(formSection.hint)} />}
            {section === 'general' && (
              <div className="form-grid cols-2">
                {isNew && !sameAs && (
                  <Field label={w('kind')} required error={err('tax_kind')} className="span-2">
                    {() => <Segmented value={kind} label={w('kind')} onValue={set('tax_kind')} options={TAX_KINDS.map((k) => ({ value: k, label: w(SHORT[k]) }))} />}
                  </Field>
                )}
                <BureauSearch label={t('bureau')} required value={values.bureau_id} shown={values.bureau}
                  onValue={(bid, ref) => { setValues((v) => ({ ...v, bureau_id: bid, bureau: ref })); setErrors(({ bureau_id: _, ...rest }) => rest); }}
                  error={err('bureau_id')} disabled={ro || (p?.payments_count ?? 0) > 0} hint={(p?.payments_count ?? 0) > 0 ? t('bureauFixedByPayments') : undefined} fieldClass="span-2" />
                <TextField label={t('projectName')} required value={values.name} onValue={set('name')} error={err('name')} readOnly={ro} fieldClass="span-2" />
                <LookupPicker label={t('type')} type="project-types" value={values.type_id} onValue={set('type_id')} error={err('type_id')} disabled={ro} />
                <LookupPicker label={t('status')} type="project-statuses" value={values.status_id} onValue={set('status_id')} error={err('status_id')} disabled={ro} />
                <TextField label={t('projectOwner')} required value={values.owner_name} onValue={set('owner_name')} error={err('owner_name')} readOnly={ro} />
                <TextField label={t('location')} value={values.location} onValue={set('location')} error={err('location')} readOnly={ro} />
                <TextField label={t('sizeM2')} value={values.size_m2} onValue={(v) => set('size_m2')(digits(v))} error={err('size_m2')} ltr readOnly={ro} required={byArea && !values.tax_manual} hint={byArea ? w('areaHint') : undefined} />
                <span />
                <DateField label={t('startDate')} value={values.start_date} onValue={set('start_date')} error={err('start_date')} disabled={ro} />
                <DateField label={t('endDate')} value={values.end_date} onValue={set('end_date')} error={err('end_date')} disabled={ro} />
                <TextArea label={t('note')} value={values.note} onValue={set('note')} error={err('note')} readOnly={ro} fieldClass="span-2" />
                {p && <SameProject project={p} onOpen={(other) => (dirty ? toast(t('unsavedTitle'), 'bad') : onOpen(other))}
                  onAdd={editable ? (k) => (dirty ? toast(t('unsavedTitle'), 'bad') : onOpen('new', 'general', { kind: k, sameAs: p })) : undefined} />}
              </div>
            )}
            {section === 'tax' && byArea && (
              <AreaTaxSection kind={kind} values={values} saved={p} errors={errors} readOnly={ro}
                onValues={(change) => { setValues((v) => ({ ...v, ...change })); setErrors((e) => Object.fromEntries(Object.entries(e).filter(([key]) => !(key in change)))); }}
                onPay={p && !dirty && can('payments.bureaus.create') ? () => payments.newPayment({ bureau: p.bureau, projectId: p.id, systemKey: `tax_${p.tax_kind}` }) : undefined} />
            )}
            {section === 'tax' && !byArea && (
              <div className="col" style={{ gap: 16 }}>
                {p && (
                  <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, minmax(0, 1fr))', gap: 12 }}>
                    <Stat label={t('supervisionTax')} value={money(p.tax, p.currency)} sub={p.installments && p.installments > 1 ? `${p.installments} ${t('installmentsWord')}` : t('oneInstallment')} />
                    <Stat label={t('paidAmount')} value={money(p.paid, p.currency)} tone="var(--c-green)" sub={`${p.payments_count} ${t('paymentsWord')}`} />
                    <Stat label={t('remaining')} value={money(p.remaining, p.currency)} sub={taxState} />
                  </div>
                )}
                <div className="form-grid">
                  <TextField label={t('projectCost')} value={values.project_cost} onValue={(v) => set('project_cost')(digits(v))} error={err('project_cost')} ltr readOnly={ro} />
                  <TextField label={t('supervisionFee')} value={values.supervision_fee} onValue={(v) => set('supervision_fee')(digits(v))} error={err('supervision_fee')} ltr readOnly={ro} />
                  <TextField label={t('feeRate')} value={values.fee_rate} onValue={(v) => set('fee_rate')(digits(v))} error={err('fee_rate')} ltr readOnly={ro} />
                  <TextField label={t('supervisionTax')} value={values.tax} onValue={(v) => set('tax')(digits(v))} error={err('tax')} ltr readOnly={ro} hint={t('taxHint')} />
                  <SelectField label={t('currency')} value={values.currency} onValue={set('currency')} error={err('currency')} disabled={ro || (p?.payments_count ?? 0) > 0}
                    options={[{ value: 'IQD', label: 'IQD' }, { value: 'USD', label: 'USD' }]} />
                  <SelectField label={t('installments')} value={values.installments} onValue={set('installments')} error={err('installments')} disabled={ro} placeholder="—"
                    options={[1, 2, 3, 4, 6, 12].map((n) => ({ value: String(n), label: n === 1 ? t('oneInstallment') : `${n} ${t('installmentsWord')}` }))} />
                </div>
              </div>
            )}
          </>
        )}
        </fieldset>
      </SideLayout>
      {failBox}
      {confirm === 'close' && (
        <MessageBox kind="warning" title={t('unsavedTitle')} onClose={() => setConfirm(null)}
          buttons={[{ label: t('discardChanges'), onClick: onClose, primary: true }, { label: t('keepEditing'), onClick: () => setConfirm(null), focus: true }]}>
          {t('unsavedText')}
        </MessageBox>
      )}
      {confirm === 'delete' && (
        <MessageBox kind="warning" title={t('deleteProject')} onClose={() => setConfirm(null)}
          buttons={[{ label: t('delete'), onClick: () => void remove(), primary: true }, { label: t('cancel'), onClick: () => setConfirm(null), focus: true }]}>
          <p>{t('confirmDelete')}</p>
          <p><b>{values.name}</b></p>
          <p className="muted small">{t('deleteProjectKeeps')}</p>
        </MessageBox>
      )}
    </Dialog>
  );
}

/* ---- Staff ------------------------------------------------------------------ */

function ProjectStaffList({ project }: { project: Project }) {
  const { t } = useI18n();
  const { can } = useAuth();
  const lookups = useLookups();
  const toast = useToast();
  const queryClient = useQueryClient();
  const menu = useMenu();
  const [adding, setAdding] = useState(false);
  const manage = can('supervision.edit');

  const removeStaff = async (s: ProjectStaff) => {
    try {
      await api.delete(`/projects/${project.id}/staff/${s.id}`);
      await queryClient.invalidateQueries({ queryKey: ['project', project.id] });
      await queryClient.invalidateQueries({ queryKey: ['projects'] });
      toast(t('removed'));
    } catch (e) {
      toast(e instanceof ApiError ? e.message : t('error'), 'bad');
    }
  };

  const columns: Column<ProjectStaff>[] = [
    { key: 'keu', label: 'KEU', width: '12%', bold: true, ltr: true, render: (s) => s.engineer?.keu_id },
    { key: 'name', label: t('fullName'), width: '38%', render: (s) => s.engineer?.full_name },
    { key: 'role', label: t('role'), width: '25%', render: (s) => lookups.label('project-staff-roles', s.role_id) },
    { key: 'note', label: t('note'), width: '25%', render: (s) => s.note },
  ];

  return (
    <>
      <Bar>
        <Button icon="userplus" variant="primary" onClick={() => setAdding(true)} disabled={!manage}>{t('addEngineerToProject')}</Button>
      </Bar>
      {project.staff.length === 0 ? <Empty>{t('noStaff')}</Empty> : (
        <Framed>
          <DataTable columns={columns} rows={project.staff} rowKey={(s) => s.id} label={t('projectStaff')}
            onContextMenu={(s, x, y) => menu.open({
              x, y, head: s.engineer?.full_name,
              items: [{ label: t('removeFromProject'), icon: 'trash', danger: true, disabled: !manage, onSelect: () => void removeStaff(s) }],
            })} />
        </Framed>
      )}
      <Menu state={menu.state} onClose={menu.close} />
      {adding && <StaffDialog projectId={project.id} onClose={() => setAdding(false)} />}
    </>
  );
}

function StaffDialog({ projectId, onClose }: { projectId: number; onClose: () => void }) {
  const { t } = useI18n();
  const toast = useToast();
  const queryClient = useQueryClient();
  const [engineer, setEngineer] = useState<{ id: number | null; ref: EngineerRef | null }>({ id: null, ref: null });
  const [role, setRole] = useState('');
  const [note, setNote] = useState('');
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);

  const save = async () => {
    setBusy(true);
    try {
      const r = await api.post<Single<Project>>(`/projects/${projectId}/staff`, { engineer_id: engineer.id, role_id: role ? Number(role) : null, note: note || null });
      queryClient.setQueryData(['project', projectId], r.data);
      await queryClient.invalidateQueries({ queryKey: ['projects'] });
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
    <Dialog title={t('addEngineerToProject')} icon="userplus" width={520} closeOnOverlay={false} onClose={onClose}
      footer={<><span className="grow" /><Button onClick={onClose}>{t('cancel')}</Button><Button variant="primary" icon="check" busy={busy} onClick={() => void save()} disabled={!engineer.id || !role}>{t('add')}</Button></>}>
      <div className="form-grid cols-2">
        <EngineerSearch label={t('engineer')} required value={engineer.id} shown={engineer.ref} onValue={(id, ref) => setEngineer({ id, ref })} error={errors.engineer_id} fieldClass="span-2" />
        <LookupPicker label={t('role')} required type="project-staff-roles" value={role} onValue={setRole} error={errors.role_id} fieldClass="span-2" />
        <TextField label={t('note')} value={note} onValue={setNote} error={errors.note} fieldClass="span-2" />
      </div>
    </Dialog>
  );
}
