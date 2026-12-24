import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { useQuery } from '@tanstack/react-query';
import { ApiError, api, type Page, type Single } from '../../lib/api';
import { TAX_KINDS, type TaxKind } from '../../lib/areaTax';
import { useAuth } from '../../lib/auth';
import { useI18n } from '../../lib/i18n';
import { useLookups } from '../../lib/lookups';
import { useSettings } from '../../lib/settings';
import type { BureauRef, Payment, Project, ProjectWork } from '../../lib/types';
import { LoadFailed, useConnectionFailBox } from '../../ui/connection';
import { Button, Chip } from '../../ui/controls';
import { Icon, type IconName } from '../../ui/Icon';
import { NavItem } from '../../ui/layout';
import { Dialog, Menu, MessageBox, SectionTitle, SideLayout, useMenu, useToast } from '../../ui/popups';
import { Bar, PaymentsList } from '../bureaus/BureauParts';
import { DocumentsSection } from '../documents/FileManager';
import { usePayments } from '../payments/PaymentDialog';
import { useReportViewer } from '../reports/ReportViewer';
import { Code, PayDot, payState, WORK_ICON } from './common';
import { DetailFields, detailsBody, detailsOf, NO_DETAILS, useProjectRefresh, useProjectSave, type Details } from './form';
import { NewProject } from './NewProject';
import { History, Overview } from './Overview';
import { ProjectQrDialog } from './ProjectQr';
import { useProjectText } from './projectText';
import { ProjectStaffList, useStaffText } from './Staff';
import { WorkSection } from './Work';

/* ---- Opening a project from anywhere ------------------------------------ */

export type ProjectSection = 'overview' | 'details' | TaxKind | 'staff' | 'payments' | 'documents' | 'history';
/** What a new project starts with: the bureau of a work, and the area from the calculator. */
export type NewProjectStart = { bureau?: BureauRef; kind?: TaxKind; area?: string };
type Target = { id: number | 'new'; section?: ProjectSection; start?: NewProjectStart; n: number };
type Opener = (id: number | 'new', section?: ProjectSection, start?: NewProjectStart) => void;
const ProjectDialogContext = createContext<Opener>(() => {});

/** Lets any screen open a project: `useProjectDialog()(id, 'staff')`, or `('new', undefined, { bureau })` for a new project of that bureau. */
export function useProjectDialog() {
  return useContext(ProjectDialogContext);
}

export function ProjectDialogProvider({ children }: { children: ReactNode }) {
  const [target, setTarget] = useState<Target | null>(null);
  /** A similar project, looked at over the New project window. */
  const [peek, setPeek] = useState<number | null>(null);
  const open = useCallback<Opener>((id, section, start) => { setPeek(null); setTarget((t) => ({ id, section, start, n: (t?.n ?? 0) + 1 })); }, []);
  return (
    <ProjectDialogContext.Provider value={open}>
      {children}
      {target && (target.id === 'new'
        ? <NewProject key={target.n} start={target.start} onSaved={(id) => open(id)} onPeek={setPeek} onClose={() => setTarget(null)} />
        : <ProjectDialog key={target.n} id={target.id} first={target.section} onClose={() => setTarget(null)} />)}
      {peek !== null && <ProjectDialog key={`peek-${peek}`} id={peek} onClose={() => setPeek(null)} />}
    </ProjectDialogContext.Provider>
  );
}

/** Starts a tax payment for a work: its bureau, its project and its payment type. */
export function usePayWork() {
  const { newPayment } = usePayments();
  return (projectId: number, w: ProjectWork) => newPayment({ bureau: w.bureau, projectId, systemKey: `tax_${w.tax_kind}` });
}

/* ---- The project window -------------------------------------------------- */

function ProjectDialog({ id, first = 'overview', onClose }: { id: number; first?: ProjectSection; onClose: () => void }) {
  const { t, number } = useI18n();
  const p = useProjectText();
  const st = useStaffText();
  const { can } = useAuth();
  const lookups = useLookups();
  const toast = useToast();
  const report = useReportViewer();
  const refresh = useProjectRefresh();
  const { run, errors, clear, busy, failBox } = useProjectSave();
  const [deleteFailBox, showDeleteFailBox] = useConnectionFailBox();
  const { confirmUnsaved } = useSettings();
  const mainRef = useRef<HTMLDivElement>(null);
  const editable = can('supervision.edit');
  const [section, setSection] = useState<ProjectSection>(first);
  const [confirm, setConfirm] = useState<'close' | 'delete' | null>(null);
  const [qr, setQr] = useState(false);
  const [values, setValues] = useState<Details>(NO_DETAILS);

  const query = useQuery({ queryKey: ['project', id], queryFn: () => api.get<Single<Project>>(`/projects/${id}`).then((r) => r.data) });
  const project = query.data;
  const saved = useMemo(() => (project ? detailsOf(project) : NO_DETAILS), [project]);
  useEffect(() => setValues(saved), [saved]);
  useEffect(() => { mainRef.current?.scrollTo({ top: 0 }); }, [section]);

  const dirty = !!project && JSON.stringify(values) !== JSON.stringify(saved);
  const isDetails = section === 'details';
  const requestClose = () => (dirty && editable && confirmUnsaved ? setConfirm('close') : onClose());
  const errorCount = Object.values(errors).filter(Boolean).length;

  const save = async () => {
    if (!editable || !dirty || busy) return;
    const done = await run(() => api.put<Single<Project>>(`/projects/${id}`, detailsBody(values)), () => void save());
    if (!done) return setSection('details');
    await refresh(done.data);
    toast(`${t('saved')}: ${done.data.code}`);
  };
  const remove = async () => {
    try {
      await api.delete(`/projects/${id}`);
      await refresh();
      toast(t('deleted'));
      onClose();
    } catch (e) {
      setConfirm(null);
      if (!showDeleteFailBox(e, 'delete', () => void remove())) toast(e instanceof ApiError ? e.message : t('error'), 'bad');
    }
  };

  const working = project?.staff.filter((s) => s.working) ?? [];
  const finishes = working.length > 0 && values.status_id !== saved.status_id && !!lookups.list('project-statuses').find((s) => String(s.id) === values.status_id)?.is_finished;
  const recalculates = Number(values.size_m2) !== Number(saved.size_m2) && !!project?.works.some((w) => w.tax_rates && w.size_m2 === null);

  const nav = (key: ProjectSection, icon: IconName, label: string, count?: ReactNode) => <NavItem key={key} icon={icon} label={label} active={section === key} onClick={() => setSection(key)} count={count} />;
  const muted = (n: number | undefined) => (n === undefined ? undefined : <span className="muted small">{number(n)}</span>);
  const attention = project?.attention.length ?? 0;

  return (
    <Dialog
      title={project ? <span className="row" style={{ gap: 10 }}><Code c={project.code} big />{project.name}</span> : t('project')}
      subtitle={project && (
        <span className="row" style={{ gap: 6, flexWrap: 'wrap', marginTop: 3 }}>
          {project.status_id && <Chip tone={project.status_id === 1 ? 'ok' : 'mute'}>{lookups.label('project-statuses', project.status_id)}</Chip>}
          <span>{[project.owner_name, project.location].filter(Boolean).join(' · ')}{project.size_m2 && <> · <span className="ltr">{number(Number(project.size_m2))}</span> {p('sqm')}</>}</span>
          {dirty && <Chip tone="warn">{t('unsaved')}</Chip>}
          {!editable && <Chip tone="info">{t('readOnly')}</Chip>}
        </span>
      )}
      icon="project" iconTone="amber" width={1060} height={740} bare closeOnOverlay={false} onClose={requestClose}
      onKeyDown={(e) => { if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') { e.preventDefault(); void save(); } }}
      footer={
        <>
          <Button icon="qr" disabled={!project} onClick={() => setQr(true)}>{p('qr')}</Button>
          {can('reports.view') && <Button icon="doc" disabled={!project} onClick={() => project && report('project-profile', { project: String(id), project__label: `${project.code} · ${project.name}` })}>{p('projectReport')}</Button>}
          {isDetails && editable && !!project && <Button variant="danger" icon="trash" onClick={() => setConfirm('delete')}>{t('delete')}</Button>}
          {errorCount > 0 && <span className="row small c-red"><Icon name="alert" size={16} />{number(errorCount)} {t('errorsToFix')}</span>}
          <span className="grow" />
          {isDetails && project && <span className="muted small">{t('lastChange')}: <span className="ltr">{project.updated_at ?? project.created_at}</span></span>}
          <Button onClick={requestClose}>{editable && dirty ? t('cancel') : t('close')}</Button>
          {editable && (isDetails || dirty) && <Button variant="primary" icon="check" shortcut="Ctrl+S" busy={busy} disabled={!dirty} onClick={() => void save()}>{t('save')}</Button>}
        </>
      }
    >
      <SideLayout
        mainRef={mainRef}
        fill={!!project && ['staff', 'payments', 'documents'].includes(section)}
        nav={
          <>
            {nav('overview', 'eye', p('overview'), attention > 0 ? <Chip tone="warn">{number(attention)}</Chip> : undefined)}
            {nav('details', 'project', p('details'), errorCount > 0 ? <Chip tone="bad">{number(errorCount)}</Chip> : undefined)}
            <div className="nav-sep" />
            {TAX_KINDS.map((k) => {
              const works = project?.works.filter((w) => w.tax_kind === k) ?? [];
              return nav(k, WORK_ICON[k], p(k), works.length > 0 ? <span className="row" style={{ gap: 4 }}>{works.map((w) => <PayDot key={w.id} w={w} />)}</span> : project ? <Icon name="plus" size={13} /> : undefined);
            })}
            <div className="nav-sep" />
            {nav('staff', 'users', t('projectStaff'), muted(project?.counts.engineers_now))}
            {can('payments.bureaus.view') && nav('payments', 'money', t('payments'), muted(project?.counts.payments))}
            {can('documents.projects.view') && nav('documents', 'folder', t('documents'))}
            {nav('history', 'clock', p('history'))}
          </>
        }
      >
        {/* Only when there is nothing to show: a failed refresh of a loaded project keeps the window usable. */}
        {query.error && !project && <LoadFailed error={query.error} onRetry={() => void query.refetch()} onClose={onClose} />}
        {query.isLoading && <div className="form-loading" role="status"><span className="spinner" style={{ width: 14, height: 14 }} />{t('loading')}</div>}
        {project && section === 'overview' && <Overview project={project} onSection={setSection} onQr={() => setQr(true)} />}
        {isDetails && (
          <fieldset className="form-fieldset" disabled={!project}>
            <SectionTitle icon="project" title={p('details')} />
            <div className="form-grid cols-2">
              <DetailFields v={values} errors={errors} readOnly={!editable} set={(change) => { setValues((v) => ({ ...v, ...change })); clear(...Object.keys(change)); }} />
              {recalculates && <div className="note-box span-2"><Icon name="info" size={15} /><span>{p('areaRecalc')}</span></div>}
              {finishes && <div className="dup-box span-2" role="status"><span className="row"><Icon name="alert" size={15} /><span>{st('finishEnds')} <b>{working.map((s) => s.engineer.full_name).join(' · ')}</b></span></span></div>}
              {project && project.joined_codes.length > 0 && <div className="note-box span-2"><Icon name="link" size={15} /><span>{p('joinedCodes')} {project.joined_codes.map((c) => <span key={c} style={{ marginInlineEnd: 8 }}><Code c={c} /></span>)}</span></div>}
            </div>
          </fieldset>
        )}
        {project && (TAX_KINDS as string[]).includes(section) && <WorkSection key={section} project={project} kind={section as TaxKind} />}
        {project && section === 'staff' && (
          <>
            <SectionTitle icon="users" title={t('projectStaff')} hint={t('projectStaffHint')} />
            <ProjectStaffList project={project} />
          </>
        )}
        {project && section === 'payments' && <ProjectPayments project={project} />}
        {project && section === 'documents' && (
          <>
            <SectionTitle icon="folder" title={t('documents')} hint={t('projectDocumentsHint')} />
            <DocumentsSection owner={{ owner: 'project', id: project.id, name: `${project.code} · ${project.name}`, no: project.id }} />
          </>
        )}
        {project && section === 'history' && <History project={project} />}
      </SideLayout>
      {failBox}
      {deleteFailBox}
      {qr && project && <ProjectQrDialog project={project} onClose={() => setQr(false)} />}
      {confirm === 'close' && (
        <MessageBox kind="warning" title={t('unsavedTitle')} onClose={() => setConfirm(null)}
          buttons={[{ label: t('discardChanges'), onClick: onClose, primary: true }, { label: t('keepEditing'), onClick: () => setConfirm(null), focus: true }]}>
          {t('unsavedText')}
        </MessageBox>
      )}
      {confirm === 'delete' && project && <DeleteProject project={project} onDelete={() => void remove()} onClose={() => setConfirm(null)} />}
    </Dialog>
  );
}

export function DeleteProject({ project, onDelete, onClose }: { project: { code: string; name: string }; onDelete: () => void; onClose: () => void }) {
  const { t } = useI18n();
  return (
    <MessageBox kind="warning" title={t('deleteProject')} onClose={onClose}
      buttons={[{ label: t('delete'), onClick: onDelete, primary: true }, { label: t('cancel'), onClick: onClose, focus: true }]}>
      <p>{t('confirmDelete')}</p>
      <p><Code c={project.code} /> · <b>{project.name}</b></p>
      <p className="muted small">{t('deleteProjectKeeps')}</p>
    </MessageBox>
  );
}

/** The payments of every bureau for this project. A new one asks which tax when more than one is still due. */
function ProjectPayments({ project }: { project: Project }) {
  const { t, number } = useI18n();
  const p = useProjectText();
  const { can } = useAuth();
  const menu = useMenu();
  const pay = usePayWork();
  const due = project.works.filter((w) => payState(w) !== 'paid');
  return (
    <>
      <SectionTitle icon="money" title={t('payments')} hint={p('allPayments')} />
      <Bar>
        <Button icon="plus" variant="primary" disabled={due.length === 0 || !can('payments.bureaus.create')}
          onClick={(e) => {
            if (due.length === 1) return pay(project.id, due[0]);
            const r = e.currentTarget.getBoundingClientRect();
            menu.open({ x: document.documentElement.dir === 'rtl' ? r.right : r.left, y: r.bottom + 4, items: due.map((w) => ({
              label: <span>{p(w.tax_kind)} · {w.bureau.name}{w.remaining !== null && <span className="muted"> · <span className="ltr">{number(Number(w.remaining))} {w.currency}</span></span>}</span>,
              icon: WORK_ICON[w.tax_kind], onSelect: () => pay(project.id, w),
            })) });
          }}>{t('payNew')}</Button>
        <span className="grow" />
        {project.works.length > 0 && due.length === 0 && <span className="muted small">{p('allSettled')}</span>}
      </Bar>
      <PaymentsList queryKey={['project', project.id, 'payments']} showYear={false} showBureau
        load={() => api.get<Page<Payment>>('/payments', { payer: 'bureau', 'filter[project_id]': project.id, per_page: 200, sort: '-paid_on' })} />
      <Menu state={menu.state} onClose={menu.close} />
    </>
  );
}
