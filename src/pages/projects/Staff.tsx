import { useState, type ReactNode } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { ApiError, api, type Single } from '../../lib/api';
import { useAuth } from '../../lib/auth';
import { fieldError } from '../../lib/errors';
import { useI18n } from '../../lib/i18n';
import { useLookups } from '../../lib/lookups';
import type { EngineerRef, Project, ProjectStaff, StaffCheck } from '../../lib/types';
import { LoadFailed } from '../../ui/connection';
import { Button, Chip, DateField, Empty, Segmented, SelectField, Spinner, TextField } from '../../ui/controls';
import { DataTable, type Column } from '../../ui/DataTable';
import { todayIso } from '../../ui/DateField';
import { Icon } from '../../ui/Icon';
import { LookupPicker } from '../../ui/LookupPicker';
import { Dialog, Menu, MessageBox, useMenu, useToast, type MenuItem } from '../../ui/popups';
import { EngineerSearch } from '../../ui/SearchBoxes';
import { Bar, Framed } from '../bureaus/BureauParts';
import { BureauName, Code } from './common';
import { useProjectDialog } from './ProjectDialog';
import { useProjectText } from './projectText';
import { WorkDialog } from './Work';

/**
 * Supervision staff: engineers a bureau contracts for one project, who do not
 * become its members (Khalat, 2026-12-24). An engineer works for one bureau at
 * a time; the API decides who may join (App\Keu\Projects\SupervisionStaff) and
 * these screens say why not.
 */

const WORDS = {
  member: ['ئەندامی نووسینگە', 'Bureau member'],
  hint: ['ئەو ئەندازیارانەی بە گرێبەست سەرپەرشتی پرۆژەکانی ئەم نووسینگەیە دەکەن. ئەندامی نووسینگە نین.', 'Engineers contracted to supervise this bureau\'s projects. They are not bureau members.'],
  kind: ['جۆر', 'Type'], from: ['دەستپێکی گرێبەست', 'Contract start'], until: ['کۆتایی گرێبەست', 'Contract end'], state: ['دۆخ', 'State'], project: ['پرۆژە', 'Project'],
  working: ['لە کاردایە', 'Working'], ended: ['تەواو بووە', 'Ended'], endContract: ['تەواوکردنی گرێبەست', 'End contract'], endedOn: ['ڕۆژی تەواوبوون', 'Ended on'],
  endText: ['ئەندازیارەکە لە مێژووی پرۆژەکەدا دەمێنێتەوە و ئیتر لەسەر ئەم پرۆژەیە کار ناکات.', 'The engineer stays in the project\'s history and no longer works on this project.'],
  editContract: ['گۆڕینی گرێبەست', 'Edit contract'],
  free: ['دەتوانرێت زیاد بکرێت', 'Can be added'],
  freeText: ['ئەندامی هیچ نووسینگەیەکی تر نییە و لەسەر پرۆژەی هیچ نووسینگەیەکی تر نییە.', 'Not a member of another bureau and not on another bureau\'s project.'],
  ownText: ['ئەندامی ئەم نووسینگەیەیە و وەک ئەندام دەمێنێتەوە.', 'A member of this bureau, and stays a member.'],
  also: ['لەم پرۆژەیەی هەمان نووسینگەشدا کار دەکات', 'Also works on this bureau\'s project'],
  no: ['ناتوانرێت زیاد بکرێت', 'Cannot be added'],
  memberElse: ['ئەندامی نووسینگەیەکی ترە', 'Member of another bureau'], staffElse: ['لەسەر پرۆژەی نووسینگەیەکی تر کار دەکات', 'On another bureau\'s project'],
  already: ['ئەم ئەندازیارە ئێستا لەسەر ئەم پرۆژەیە کار دەکات.', 'This engineer is already on this project.'],
  deceased: ['ئەم ئەندازیارە کۆچی دوایی کردووە.', 'This engineer is marked as deceased.'],
  since: ['لە', 'Since'],
  fixMember: ['سەرەتا دەبێت لەو نووسینگەیە وەک ئەندام لابرێت.', 'That bureau must remove the engineer as a member first.'],
  fixStaff: ['سەرەتا دەبێت گرێبەستەکەی لەو پرۆژەیە تەواو بکرێت.', 'The contract on that project must end first.'],
  now: ['ئێستا', 'Now'], people: ['ئەندازیار', 'engineers'],
  none: ['دیاری نەکراوە', 'Not specified'], expired: ['بەسەرچووە', 'Contract expired'],
  noneHint: ['ئەگەر بەروارەکە دیاری نەکراوە، بە بەتاڵی بەجێی بهێڵە.', 'Leave a date empty if it is not specified.'],
  openProject: ['کردنەوەی پرۆژە', 'Open project'],
  nobody: ['هیچ ئەندازیارێک نییە.', 'No engineers here.'],
  remove: ['سڕینەوە لە پرۆژە', 'Delete from project'],
  removeText: ['تەنها بۆ ئەندازیارێک کە بە هەڵە زیادکراوە: لە مێژووی پرۆژەکەشدا نامێنێت. ئەگەر کارەکەی تەواو بووە، «تەواوکردنی گرێبەست» بەکاربهێنە.', 'Only for an engineer added by mistake: they also leave the project\'s history. When the work has ended, use “End contract”.'],
  finishEnds: ['بە پاشەکەوتکردن گرێبەستی ئەندازیارانی ئەم پرۆژەیە تەواو دەبێت:', 'Saving ends the contracts of the engineers on this project:'],
} satisfies Record<string, [string, string]>;

export function useStaffText() {
  const { lang } = useI18n();
  return (key: keyof typeof WORDS) => WORDS[key][lang === 'en' ? 1 : 0];
}

/* ---- May this engineer work here? ---------------------------------------- */

/** Asks the API whether the engineer may work for this bureau (on this project). */
export function useStaffCheck(engineerId: number | null, bureauId: number | null, projectId?: number) {
  const query = useQuery({
    queryKey: ['staff-check', engineerId, bureauId, projectId],
    queryFn: () => api.get<Single<StaffCheck>>(`/engineers/${engineerId}/staff-check`, { bureau_id: bureauId, project_id: projectId }).then((r) => r.data),
    enabled: !!engineerId && !!bureauId,
    staleTime: 0,
    gcTime: 0,
  });
  return query.data;
}
const mayJoin = (c: StaffCheck) => c.state === 'free' || c.state === 'own_member';

/** Green when the engineer can be added; red with the bureau, the project and what to do when not. */
export function StaffCheckCard({ check: c }: { check: StaffCheck }) {
  const w = useStaffText();
  if (mayJoin(c)) {
    return (
      <div className="st-check ok span-2" role="status">
        <Icon name="check" size={18} />
        <div>
          <b>{w('free')}</b>
          <span>{w(c.state === 'free' ? 'freeText' : 'ownText')}</span>
          {c.projects.length > 0 && <span>{w('also')}: <b>{c.projects.map((x) => `${x.code} ${x.name}`).join(' · ')}</b></span>}
        </div>
      </div>
    );
  }
  if (c.state === 'already' || c.state === 'deceased') {
    return <div className="st-check bad span-2" role="alert"><Icon name="alert" size={18} /><div><b>{w('no')}</b><span>{w(c.state)}</span></div></div>;
  }
  const member = c.state === 'member_elsewhere';
  return (
    <div className="st-check bad span-2" role="alert">
      <Icon name="alert" size={18} />
      <div>
        <b>{w('no')}: {w(member ? 'memberElse' : 'staffElse')}</b>
        {c.bureau && <span className="st-where"><Icon name="building" size={14} /><span className="ltr">{c.bureau.keu_id}</span> · <b>{c.bureau.name}</b></span>}
        {c.project && <span className="st-where"><Icon name="project" size={14} /><Code c={c.project.code} /><b>{c.project.name}</b></span>}
        {c.since && <span>{w('since')} <span className="ltr">{c.since}</span></span>}
        <span>{w(member ? 'fixMember' : 'fixStaff')}</span>
      </div>
    </div>
  );
}

/* ---- Cells ---------------------------------------------------------------- */

function ContractDate({ value }: { value: string | null }) {
  const w = useStaffText();
  return value ? <span className="ltr">{value}</span> : <span className="muted">{w('none')}</span>;
}

/** The engineer's name, with a warning when they work for another bureau too (records from before the rules). */
function NameCell({ s }: { s: ProjectStaff }) {
  const w = useStaffText();
  const why = s.problem && `${w(s.problem.state === 'member_elsewhere' ? 'memberElse' : 'staffElse')}: ${s.problem.bureau.keu_id} · ${s.problem.bureau.name}`;
  return <span className="row" style={{ gap: 6 }}>{s.engineer.full_name}{why && <span className="c-amber" title={why}><Icon name="alert" size={14} /></span>}</span>;
}

export function StaffState({ s }: { s: ProjectStaff }) {
  const w = useStaffText();
  if (s.expired) return <Chip tone="warn">{w('expired')}</Chip>;
  if (s.working) return <Chip tone="ok">{w('working')}</Chip>;
  return <span className="muted">{w('ended')}{s.ended_on && <><br /><span className="ltr small">{s.ended_on}</span></>}</span>;
}

/* ---- Changing a contract -------------------------------------------------- */

/** After any change: the project, its bureau, and the lists that show them. */
function useRefresh() {
  const queryClient = useQueryClient();
  return (s: { project_id: number; engineer_id: number; bureau: { id: number } }) => Promise.all(
    [['project', s.project_id], ['projects'], ['staff-check'], ['bureau', s.bureau.id, 'supervision-staff'], ['engineer', s.engineer_id, 'bureau-history']].map((queryKey) => queryClient.invalidateQueries({ queryKey })),
  );
}

/** Runs a save: shows the API's messages on the fields, and closes when it worked. */
function useSave(onClose: () => void) {
  const { t } = useI18n();
  const toast = useToast();
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const save = async (action: () => Promise<unknown>) => {
    setBusy(true);
    try {
      await action();
      toast(t('saved'));
      onClose();
    } catch (e) {
      if (e instanceof ApiError && e.status === 422) {
        const found = Object.fromEntries(Object.keys(e.errors).map((key) => [key, fieldError(e.field(key) ?? '', t)]));
        setErrors(found);
        if (found.project) toast(found.project, 'bad');
      } else toast(e instanceof ApiError ? e.message : t('error'), 'bad');
    } finally {
      setBusy(false);
    }
  };
  return { save, errors, busy };
}

function StaffCard({ s }: { s: ProjectStaff }) {
  const lookups = useLookups();
  return (
    <div className="owner-card" style={{ padding: '10px 12px' }}>
      <span className="avatar" style={{ width: 36, height: 36 }}>{s.engineer.full_name.slice(0, 1)}</span>
      <div className="col grow" style={{ gap: 3 }}>
        <b>{s.engineer.full_name}</b>
        <span className="muted small">{lookups.label('project-staff-roles', s.role_id)} · <Code c={s.project.code} /> {s.project.name}</span>
      </div>
    </div>
  );
}

function EditContract({ s, onClose }: { s: ProjectStaff; onClose: () => void }) {
  const { t } = useI18n();
  const w = useStaffText();
  const refresh = useRefresh();
  const { save, errors, busy } = useSave(onClose);
  const [role, setRole] = useState(String(s.role_id));
  const [from, setFrom] = useState(s.starts_on ?? '');
  const [until, setUntil] = useState(s.ends_on ?? '');
  const [note, setNote] = useState(s.note ?? '');
  const submit = () => save(async () => {
    await api.put(`/projects/${s.project_id}/staff/${s.id}`, { role_id: Number(role), starts_on: from || null, ends_on: until || null, note: note || null });
    await refresh(s);
  });
  return (
    <Dialog title={w('editContract')} subtitle={`${s.engineer.full_name} · ${s.project.code} · ${s.project.name}`} icon="calendar" width={520} closeOnOverlay={false} onClose={onClose}
      footer={<><span className="grow" /><Button onClick={onClose}>{t('cancel')}</Button><Button variant="primary" icon="check" busy={busy} disabled={!role} onClick={() => void submit()}>{t('save')}</Button></>}>
      <div className="form-grid cols-2">
        <LookupPicker label={t('role')} required type="project-staff-roles" value={role} onValue={setRole} error={errors.role_id} fieldClass="span-2" />
        <DateField label={w('from')} value={from} onValue={setFrom} error={errors.starts_on} />
        <DateField label={w('until')} value={until} onValue={setUntil} error={errors.ends_on} />
        <span className="muted small span-2" style={{ marginTop: -6 }}>{w('noneHint')}</span>
        <TextField label={t('note')} value={note} onValue={setNote} error={errors.note} fieldClass="span-2" />
      </div>
    </Dialog>
  );
}

function EndContract({ s, onClose }: { s: ProjectStaff; onClose: () => void }) {
  const { t } = useI18n();
  const w = useStaffText();
  const refresh = useRefresh();
  const { save, errors, busy } = useSave(onClose);
  const [on, setOn] = useState(todayIso());
  const submit = () => save(async () => {
    await api.post(`/projects/${s.project_id}/staff/${s.id}/end`, { ended_on: on });
    await refresh(s);
  });
  return (
    <Dialog title={w('endContract')} icon="leave" iconTone="amber" width={480} onClose={onClose}
      footer={<><span className="grow" /><Button onClick={onClose}>{t('cancel')}</Button><Button variant="primary" icon="check" busy={busy} disabled={!on} onClick={() => void submit()}>{w('endContract')}</Button></>}>
      <StaffCard s={s} />
      <p className="muted small" style={{ margin: '10px 0 12px' }}>{w('endText')}</p>
      <div className="form-grid cols-2"><DateField label={w('endedOn')} required value={on} onValue={setOn} error={errors.ended_on} /></div>
    </Dialog>
  );
}

function RemoveStaff({ s, onClose }: { s: ProjectStaff; onClose: () => void }) {
  const { t } = useI18n();
  const w = useStaffText();
  const refresh = useRefresh();
  const { save } = useSave(onClose);
  const submit = () => save(async () => {
    await api.delete(`/projects/${s.project_id}/staff/${s.id}`);
    await refresh(s);
  });
  return (
    <MessageBox kind="warning" title={w('remove')} onClose={onClose}
      buttons={[{ label: t('delete'), onClick: () => void submit(), primary: true }, { label: t('cancel'), onClick: onClose, focus: true }]}>
      <StaffCard s={s} />
      <p>{w('removeText')}</p>
    </MessageBox>
  );
}

/** What staff can do with a contract, for the buttons and the right-click menu of both lists. */
function useContractActions() {
  const { can } = useAuth();
  const w = useStaffText();
  const [open, setOpen] = useState<{ kind: 'edit' | 'end' | 'remove'; s: ProjectStaff } | null>(null);
  const manage = can('supervision.edit');
  const close = () => setOpen(null);
  const items = (s: ProjectStaff): MenuItem[] => [
    { label: w('editContract'), icon: 'calendar', disabled: !manage, onSelect: () => setOpen({ kind: 'edit', s }) },
    { label: w('endContract'), icon: 'leave', disabled: !manage || !s.working, onSelect: () => setOpen({ kind: 'end', s }) },
    ...(can('project-staff.remove') ? [{ separator: true } as MenuItem, { label: w('remove'), icon: 'trash', danger: true, onSelect: () => setOpen({ kind: 'remove', s }) } as MenuItem] : []),
  ];
  const buttons = (s: ProjectStaff | undefined) => (
    <>
      <Button icon="calendar" disabled={!manage || !s} onClick={() => s && setOpen({ kind: 'edit', s })}>{w('editContract')}</Button>
      <Button icon="leave" disabled={!manage || !s?.working} onClick={() => s && setOpen({ kind: 'end', s })}>{w('endContract')}</Button>
    </>
  );
  const dialog = open && (open.kind === 'edit' ? <EditContract s={open.s} onClose={close} /> : open.kind === 'end' ? <EndContract s={open.s} onClose={close} /> : <RemoveStaff s={open.s} onClose={close} />);
  return { manage, items, buttons, dialog };
}

/* ---- Project › Supervision staff ------------------------------------------ */

/** Everyone who works or worked on a project. */
export function ProjectStaffList({ project }: { project: Project }) {
  const { t, number } = useI18n();
  const w = useStaffText();
  const lookups = useLookups();
  const menu = useMenu();
  const actions = useContractActions();
  const p = useProjectText();
  const [adding, setAdding] = useState(false);
  const [addingWork, setAddingWork] = useState(false);
  const supervised = project.works.some((x) => x.tax_kind === 'supervision');
  const [selected, setSelected] = useState<number | null>(null);
  const finished = lookups.list('project-statuses').find((s) => s.id === project.status_id)?.is_finished ?? false;
  const columns: Column<ProjectStaff>[] = [
    { key: 'keu', label: 'KEU', width: '8%', bold: true, ltr: true, render: (s) => s.engineer.keu_id },
    { key: 'name', label: t('fullName'), width: '19%', render: (s) => <NameCell s={s} /> },
    { key: 'bureau', label: t('bureau'), width: '10%', ltr: true, render: (s) => <span title={s.bureau.name}>{s.bureau.keu_id}</span> },
    { key: 'kind', label: w('kind'), width: '16%', render: (s) => (s.member ? <Chip tone="info">{w('member')}</Chip> : <Chip tone="ok">{t('projectStaff')}</Chip>) },
    { key: 'role', label: t('role'), width: '11%', render: (s) => lookups.label('project-staff-roles', s.role_id) },
    { key: 'from', label: w('from'), width: '11%', render: (s) => <ContractDate value={s.starts_on} /> },
    { key: 'until', label: w('until'), width: '11%', render: (s) => <ContractDate value={s.ends_on} /> },
    { key: 'state', label: w('state'), width: '14%', render: (s) => <StaffState s={s} /> },
  ];
  return (
    <>
      <Bar>
        <Button icon="userplus" variant="primary" onClick={() => setAdding(true)} disabled={!actions.manage || finished || !supervised}>{t('addEngineerToProject')}</Button>
        {actions.buttons(project.staff.find((s) => s.id === selected))}
        <span className="grow" />
        <span className="muted small">{w('now')}: {number(project.staff.filter((s) => s.working).length)} {w('people')}</span>
      </Bar>
      {!supervised && (
        <div className="note-box" style={{ alignItems: 'center', marginBottom: 10 }}>
          <Icon name="info" size={15} /><span className="grow">{p('noSupervision')}</span>
          {actions.manage && <Button size="sm" icon="plus" onClick={() => setAddingWork(true)}>{p('addBureau')}</Button>}
        </div>
      )}
      {project.staff.length === 0 ? (supervised && <Empty>{t('noStaff')}</Empty>) : (
        <Framed>
          <DataTable columns={columns} rows={project.staff} rowKey={(s) => s.id} label={t('projectStaff')} dim={(s) => !s.working} selected={selected} onSelect={(s) => setSelected(s.id)}
            onContextMenu={(s, x, y) => { setSelected(s.id); menu.open({ x, y, head: s.engineer.full_name, items: actions.items(s) }); }} />
        </Framed>
      )}
      <Menu state={menu.state} onClose={menu.close} />
      {actions.dialog}
      {adding && <AddStaff project={project} onClose={() => setAdding(false)} />}
      {addingWork && <WorkDialog project={project} kind="supervision" onClose={() => setAddingWork(false)} />}
    </>
  );
}

function AddStaff({ project, onClose }: { project: Project; onClose: () => void }) {
  const { t } = useI18n();
  const w = useStaffText();
  const refresh = useRefresh();
  const { save, errors, busy } = useSave(onClose);
  const [engineer, setEngineer] = useState<{ id: number | null; ref: EngineerRef | null }>({ id: null, ref: null });
  const [role, setRole] = useState('');
  const [from, setFrom] = useState(todayIso());
  const [until, setUntil] = useState('');
  const [note, setNote] = useState('');
  // The engineer works for the bureau that supervises the project (two of them only after old records were joined).
  const works = project.works.filter((x) => x.tax_kind === 'supervision');
  const [workId, setWorkId] = useState(works[0]?.id);
  const work = works.find((x) => x.id === workId) ?? works[0];
  const check = useStaffCheck(engineer.id, work?.bureau.id ?? null, project.id);
  const refused = !!check && !mayJoin(check);
  const submit = () => save(async () => {
    await api.post(`/projects/${project.id}/staff`, { engineer_id: engineer.id, work_id: work.id, role_id: Number(role), starts_on: from || null, ends_on: until || null, note: note || null });
    await refresh({ project_id: project.id, engineer_id: engineer.id!, bureau: work.bureau });
  });
  return (
    <Dialog title={t('addEngineerToProject')} subtitle={work && <><Code c={project.code} /> · <BureauName b={work.bureau} /></>} icon="userplus" width={600} closeOnOverlay={false} onClose={onClose}
      footer={<><span className="grow" /><Button onClick={onClose}>{t('cancel')}</Button><Button variant="primary" icon="check" busy={busy} onClick={() => void submit()} disabled={!engineer.id || !role || !work || refused}>{t('add')}</Button></>}>
      <div className="form-grid cols-2">
        {works.length > 1 && <SelectField label={t('bureau')} value={String(work.id)} onValue={(v) => setWorkId(Number(v))} options={works.map((x) => ({ value: String(x.id), label: `${x.bureau.keu_id} · ${x.bureau.name}` }))} fieldClass="span-2" />}
        <EngineerSearch label={t('engineer')} required value={engineer.id} shown={engineer.ref} onValue={(id, ref) => setEngineer({ id, ref })} error={refused ? undefined : errors.engineer_id} fieldClass="span-2" />
        {check && <StaffCheckCard check={check} />}
        <LookupPicker label={t('role')} required type="project-staff-roles" value={role} onValue={setRole} error={errors.role_id} disabled={refused} fieldClass="span-2" />
        <DateField label={w('from')} value={from} onValue={setFrom} error={errors.starts_on} disabled={refused} />
        <DateField label={w('until')} value={until} onValue={setUntil} error={errors.ends_on} disabled={refused} />
        <span className="muted small span-2" style={{ marginTop: -6 }}>{w('noneHint')}</span>
        <TextField label={t('note')} value={note} onValue={setNote} error={errors.note} readOnly={refused} fieldClass="span-2" />
      </div>
    </Dialog>
  );
}

/* ---- Bureau › Supervision staff ------------------------------------------- */

/** Everyone on this bureau's projects who is not its member, now and before. */
export function BureauStaff({ bureauId }: { bureauId: number }) {
  const { t, number } = useI18n();
  const w = useStaffText();
  const lookups = useLookups();
  const menu = useMenu();
  const openProject = useProjectDialog();
  const actions = useContractActions();
  const [view, setView] = useState<'now' | 'ended'>('now');
  const [selected, setSelected] = useState<number | null>(null);
  const staff = useQuery({
    queryKey: ['bureau', bureauId, 'supervision-staff'],
    queryFn: () => api.get<Single<ProjectStaff[]>>(`/bureaus/${bureauId}/supervision-staff`).then((r) => r.data),
  });
  const all = (staff.data ?? []).filter((s) => !s.member);
  const working = all.filter((s) => s.working);
  const now = view === 'now';
  const rows = now ? working : all.filter((s) => !s.working);
  const chosen = rows.find((s) => s.id === selected);
  const problems = working.filter((s) => s.problem);
  const columns: Column<ProjectStaff>[] = [
    { key: 'keu', label: 'KEU', width: '9%', bold: true, ltr: true, render: (s) => s.engineer.keu_id },
    { key: 'name', label: t('fullName'), width: '24%', render: (s) => <NameCell s={s} /> },
    { key: 'field', label: t('field'), width: '12%', render: (s) => lookups.label('fields', s.engineer.field_id) },
    { key: 'project', label: w('project'), width: '24%', render: (s) => <button type="button" className="linkish" onClick={() => openProject(s.project_id, 'staff')}><Code c={s.project.code} /> {s.project.name}</button> },
    { key: 'role', label: t('role'), width: '11%', render: (s) => lookups.label('project-staff-roles', s.role_id) },
    { key: 'from', label: w('from'), width: '10%', render: (s) => <ContractDate value={s.starts_on} /> },
    now
      ? { key: 'until', label: w('until'), width: '10%', render: (s) => (s.expired ? <span className="c-amber" title={w('expired')}><ContractDate value={s.ends_on} /> <Icon name="clock" size={13} /></span> : <ContractDate value={s.ends_on} />) }
      : { key: 'ended', label: w('endedOn'), width: '10%', render: (s) => <ContractDate value={s.ended_on} /> },
  ];
  if (staff.error && !staff.data) return <LoadFailed error={staff.error} onRetry={() => void staff.refetch()} />;
  return (
    <>
      <Bar>
        <Segmented value={view} label={w('state')} onValue={setView}
          options={[{ value: 'now', label: `${w('now')} (${number(working.length)})` }, { value: 'ended', label: `${w('ended')} (${number(all.length - working.length)})` }]} />
        <span className="grow" />
        <Button icon="project" disabled={!chosen} onClick={() => chosen && openProject(chosen.project_id, 'staff')}>{w('openProject')}</Button>
        {actions.buttons(chosen)}
      </Bar>
      {staff.isLoading ? <div className="empty"><Spinner /></div> : rows.length === 0 ? <Empty>{w('nobody')}</Empty> : (
        <Framed>
          <DataTable columns={columns} rows={rows} rowKey={(s) => s.id} label={t('projectStaff')} selected={selected} onSelect={(s) => setSelected(s.id)}
            onContextMenu={(s, x, y) => {
              setSelected(s.id);
              menu.open({ x, y, head: s.engineer.full_name, items: [{ label: w('openProject'), icon: 'project', onSelect: () => openProject(s.project_id, 'staff') }, ...actions.items(s)] });
            }} />
        </Framed>
      )}
      {now && problems.length > 0 && <Problems rows={problems} />}
      <Menu state={menu.state} onClose={menu.close} />
      {actions.dialog}
    </>
  );
}

function Problems({ rows }: { rows: ProjectStaff[] }): ReactNode {
  const w = useStaffText();
  return (
    <div className="dup-box st-problems">
      {rows.map((s) => s.problem && (
        <span key={s.id} className="row">
          <Icon name="alert" size={15} />
          <span><b>{s.engineer.full_name}</b>: {w(s.problem.state === 'member_elsewhere' ? 'memberElse' : 'staffElse')} (<span className="ltr">{s.problem.bureau.keu_id}</span> · {s.problem.bureau.name})</span>
        </span>
      ))}
    </div>
  );
}

/* ---- Engineer › Bureau history › Projects --------------------------------- */

/** The supervision projects an engineer works or worked on. */
export function EngineerProjects({ rows }: { rows: ProjectStaff[] }) {
  const { t } = useI18n();
  const w = useStaffText();
  const lookups = useLookups();
  const columns: Column<ProjectStaff>[] = [
    { key: 'project', label: w('project'), width: '25%', render: (s) => <><Code c={s.project.code} /> <b>{s.project.name}</b></> },
    { key: 'bureau', label: t('bureau'), width: '24%', render: (s) => <span><span className="muted ltr">{s.bureau.keu_id}</span> · {s.bureau.name}</span> },
    { key: 'role', label: t('role'), width: '12%', render: (s) => lookups.label('project-staff-roles', s.role_id) },
    { key: 'from', label: w('from'), width: '12%', render: (s) => <ContractDate value={s.starts_on} /> },
    { key: 'until', label: w('until'), width: '12%', render: (s) => <ContractDate value={s.ends_on} /> },
    { key: 'state', label: w('state'), width: '15%', render: (s) => <StaffState s={s} /> },
  ];
  return <DataTable columns={columns} rows={rows} rowKey={(s) => s.id} label={t('projectStaff')} dim={(s) => !s.working} />;
}
