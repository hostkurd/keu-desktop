import { useState, type ReactNode } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { ApiError, api, type Single } from '../../lib/api';
import { useAuth } from '../../lib/auth';
import { useI18n } from '../../lib/i18n';
import { useLookups } from '../../lib/lookups';
import { fieldError } from '../../lib/errors';
import { StaffCheckCard, useStaffCheck } from '../projects/Staff';
import type { BureauField, BureauMember, BureauRef, Engineer, EngineerRef } from '../../lib/types';
import { Button, Chip, DateField, SelectField, Spinner, TextArea } from '../../ui/controls';
import { BureauSearch, EngineerSearch } from '../../ui/SearchBoxes';
import { Icon } from '../../ui/Icon';
import { LookupPicker } from '../../ui/LookupPicker';
import { Dialog, type MenuItem, useToast, MessageBox } from '../../ui/popups';

/**
 * Everything staff do with a bureau membership, shared by the bureau dialog
 * (Members section) and the Bureau engineers screen: add / edit, make or
 * remove Head of Department, part time / full time, leaving, delete.
 */

const today = () => new Date().toISOString().slice(0, 10);

/** The role of a member; Head of Department gets the gold chip. */
export function RoleCell({ m }: { m: BureauMember }) {
  const lookups = useLookups();
  const label = lookups.label('bureau-member-roles', m.role_id);
  return m.is_head ? <HeadChip label={label} /> : <span>{label}</span>;
}

export function HeadChip({ label }: { label?: string }) {
  const { t } = useI18n();
  return <Chip tone="head" title={t('headOfDept')}><Icon name="crown" size={12} />{label || t('headOfDept')}</Chip>;
}

/** The Head of Department of one bureau field, from its current members. Old data can have two. */
export function FieldHeads({ field, optional }: { field: BureauField; /** The bureau type needs no head (Engineering): no warning when there is none. */ optional?: boolean }) {
  const { t } = useI18n();
  const heads = field.heads ?? [];
  if (heads.length === 0 && optional) return <span className="muted small">{t('noHead')}</span>;
  if (heads.length === 0) return <span className="row c-amber" style={{ gap: 6 }}><Icon name="alert" size={14} />{t('noHead')}</span>;
  if (heads.length === 1) return <><HeadChip /><b>{heads[0].full_name}</b><span className="muted ltr small">KEU {heads[0].keu_id}</span></>;
  return (
    <span className="row c-amber" style={{ gap: 6, minWidth: 0 }} title={heads.map((h) => `${h.keu_id} · ${h.full_name}`).join('\n')}>
      <Icon name="alert" size={14} />
      <b style={{ whiteSpace: 'nowrap' }}>{t('warnTwoHeads')}:</b>
      <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{heads.map((h) => h.full_name).join('، ')}</span>
    </span>
  );
}

/** Pick the Head of Department of a field from the bureau's current members of that field. */
export function ChooseHead({ field, members, onPick, onClose }: { field: BureauField; members: BureauMember[]; onPick: (m: BureauMember) => void; onClose: () => void }) {
  const { t } = useI18n();
  const lookups = useLookups();
  const heads = field.heads ?? [];
  // One head: offer the others. Two heads (old data): offer everyone, so staff can keep one of them.
  const options = members.filter((m) => m.current && m.engineer?.field_id === field.field_id && (heads.length > 1 || !m.is_head));
  const [id, setId] = useState(options[0] ? String(options[0].id) : '');
  return (
    <Dialog title={`${heads.length ? t('changeHead') : t('chooseHead')} · ${lookups.label('fields', field.field_id)}`} icon="crown" iconTone="amber" width={480} onClose={onClose}
      footer={<><span className="grow" /><Button onClick={onClose}>{t('cancel')}</Button>
        <Button variant="primary" icon="crown" disabled={!id} onClick={() => { const m = options.find((x) => String(x.id) === id); if (m) onPick(m); }}>{t('promoteHead')}</Button></>}>
      {heads.length > 1 && <p className="small c-amber" style={{ margin: '0 0 12px' }}>{t('twoHeadsPick')}</p>}
      {options.length === 0 ? <p className="muted" style={{ margin: 0 }}>{t('noMembersInField')}</p> : (
        <SelectField label={t('engineer')} value={id} onValue={setId}
          options={options.map((m) => ({ value: String(m.id), label: `${m.engineer?.keu_id} · ${m.engineer?.full_name}${m.is_head ? ` (${t('headOfDept')})` : ''}` }))} />
      )}
      <p className="muted small" style={{ margin: '12px 0 0' }}>{t('chooseHeadHint')}</p>
    </Dialog>
  );
}

/** Work time chip: full time solid, part time light. */
export function WorkTimeCell({ id }: { id: number | null }) {
  const lookups = useLookups();
  if (!id) return <span className="muted">—</span>;
  const entry = lookups.list('work-times').find((e) => e.id === id);
  const full = entry?.name_en?.toLowerCase().startsWith('full') ?? false;
  return <Chip tone={full ? 'info' : 'mute'}>{lookups.label('work-times', id)}</Chip>;
}

function useErrorToast() {
  const { t } = useI18n();
  const toast = useToast();
  return (e: unknown) => {
    if (e instanceof ApiError && e.status === 422) {
      const first = Object.keys(e.errors)[0];
      toast(first === 'role_id' && /field/i.test(e.field(first) ?? '') ? t('fieldNotInBureau') : fieldError(e.field(first) ?? e.message, t), 'bad');
    } else toast(e instanceof ApiError ? e.message : t('error'), 'bad');
  };
}

type Pending =
  | { kind: 'edit'; member: BureauMember | null; bureau?: BureauRef | null }
  | { kind: 'promote'; member: BureauMember; current: BureauMember }
  | { kind: 'demote'; member: BureauMember }
  | { kind: 'end'; member: BureauMember }
  | { kind: 'delete'; member: BureauMember };

/** Menu items and dialogs for bureau members. Render `dialogs` once. */
export function useMemberActions() {
  const { t, name } = useI18n();
  const { can } = useAuth();
  const lookups = useLookups();
  const toast = useToast();
  const showError = useErrorToast();
  const queryClient = useQueryClient();
  const [pending, setPending] = useState<Pending | null>(null);
  const manage = can('bureaus.members');

  const refresh = async (bureauId: number) => {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: ['bureau', bureauId] }),
      queryClient.invalidateQueries({ queryKey: ['bureau-members'] }),
      queryClient.invalidateQueries({ queryKey: ['bureaus'] }),
    ]);
  };
  const post = async (m: BureauMember, action: string, body: object, msg: string) => {
    try {
      await api.post(`/bureaus/${m.bureau_id}/members/${m.id}/${action}`, body);
      await refresh(m.bureau_id);
      toast(msg);
      return true;
    } catch (e) {
      showError(e);
      return false;
    }
  };

  /** Make Head of Department; when the field has a head, ask what happens to them first. */
  const promote = async (m: BureauMember) => {
    try {
      const members = await api.get<Single<BureauMember[]>>(`/bureaus/${m.bureau_id}/members`, { current: 1 }).then((r) => r.data);
      const clash = members.find((o) => o.id !== m.id && o.is_head && o.engineer?.field_id === m.engineer?.field_id);
      if (clash) setPending({ kind: 'promote', member: m, current: clash });
      else await post(m, 'promote', {}, `${t('headOfDept')}: ${m.engineer?.full_name ?? ''}`);
    } catch (e) {
      showError(e);
    }
  };

  const items = (m: BureauMember): MenuItem[] => {
    const times = lookups.list('work-times');
    return [
      { label: manage ? t('openEdit') : t('open'), icon: 'edit', shortcut: 'Enter', onSelect: () => setPending({ kind: 'edit', member: m }) },
      { separator: true },
      m.is_head
        ? { label: t('demoteHead'), icon: 'demote', tone: 'amber', disabled: !manage || !m.current, onSelect: () => setPending({ kind: 'demote', member: m }) }
        : { label: t('promoteHead'), icon: 'crown', tone: 'amber', disabled: !manage || !m.current, onSelect: () => void promote(m) },
      ...times.map((w): MenuItem => ({
        label: `${t('workTime')}: ${name(w)}`,
        icon: m.work_time_id === w.id ? 'check' : 'clock',
        tone: m.work_time_id === w.id ? 'green' : 'gray',
        disabled: !manage || m.work_time_id === w.id,
        onSelect: () => void post(m, 'work-time', { work_time_id: w.id }, `${t('workTime')}: ${name(w)}`),
      })),
      { separator: true },
      { label: t('endMembership'), icon: 'leave', disabled: !manage || !m.current, onSelect: () => setPending({ kind: 'end', member: m }) },
      { label: t('removeEntry'), icon: 'trash', danger: true, disabled: !manage, onSelect: () => setPending({ kind: 'delete', member: m }) },
    ];
  };

  const close = () => setPending(null);
  const dialogs = pending && (
    <>
      {pending.kind === 'edit' && <MemberDialog member={pending.member} bureau={pending.bureau ?? null} onSaved={refresh} onClose={close} />}
      {pending.kind === 'promote' && (
        <RoleChoice
          title={t('replaceHeadTitle')} icon="crown" member={pending.current}
          text={<><p style={{ margin: '0 0 10px' }}>{t('replaceHeadText')}</p><MemberCard m={pending.current} /><p style={{ margin: '12px 0 0' }}>{t('replaceHeadAsk')}</p></>}
          confirm={`${t('promoteHead')}: ${pending.member.engineer?.full_name ?? ''}`}
          onConfirm={(role) => post(pending.member, 'promote', { demote_to_role_id: role }, `${t('headOfDept')}: ${pending.member.engineer?.full_name ?? ''}`)}
          onClose={close} />
      )}
      {pending.kind === 'demote' && (
        <RoleChoice
          title={t('demoteHead')} icon="demote" member={pending.member}
          text={<><MemberCard m={pending.member} /><p style={{ margin: '12px 0 0' }}>{t('demoteAsk')}</p></>}
          confirm={t('demoteHeadShort')}
          onConfirm={(role) => post(pending.member, 'demote', { role_id: role }, t('saved'))}
          onClose={close} />
      )}
      {pending.kind === 'end' && <EndDialog m={pending.member} onConfirm={(left, note) => post(pending.member, 'end', { left_on: left, note }, t('saved'))} onClose={close} />}
      {pending.kind === 'delete' && (
        <MessageBox kind="warning" title={t('removeEntry')} onClose={close}
          buttons={[{ label: t('delete'), onClick: () => void (async () => {
            try {
              await api.delete(`/bureaus/${pending.member.bureau_id}/members/${pending.member.id}`);
              await refresh(pending.member.bureau_id);
              toast(t('deleted'));
              close();
            } catch (e) { showError(e); }
          })(), primary: true }, { label: t('cancel'), onClick: close, focus: true }]}>
          <MemberCard m={pending.member} />
          {pending.member.is_head && pending.member.current && <HeadWarning m={pending.member} />}
          <p>{t('removeMemberText')}</p>
        </MessageBox>
      )}
    </>
  );

  return {
    items,
    dialogs,
    manage,
    edit: (member: BureauMember | null, bureau?: BureauRef | null) => setPending({ kind: 'edit', member, bureau }),
    promote: (m: BureauMember) => void promote(m),
    demote: (m: BureauMember) => setPending({ kind: 'demote', member: m }),
    end: (m: BureauMember) => setPending({ kind: 'end', member: m }),
    remove: (m: BureauMember) => setPending({ kind: 'delete', member: m }),
    workTime: (m: BureauMember, id: number) => void post(m, 'work-time', { work_time_id: id }, t('saved')),
  };
}

/** A small card naming a member: name, KEU, role, field. */
export function MemberCard({ m }: { m: BureauMember }) {
  const lookups = useLookups();
  return (
    <div className="owner-card" style={{ padding: '10px 12px' }}>
      <span className="avatar" style={{ width: 36, height: 36 }}>{m.engineer?.full_name.slice(0, 1)}</span>
      <div className="col grow" style={{ gap: 3 }}>
        <b>{m.engineer?.full_name}</b>
        <span className="row small" style={{ gap: 6, flexWrap: 'wrap' }}>
          <span className="muted ltr">KEU {m.engineer?.keu_id}</span>
          <RoleCell m={m} />
          {m.engineer?.field_id && <span className="muted">· {lookups.label('fields', m.engineer.field_id)}</span>}
        </span>
      </div>
    </div>
  );
}

function RoleChoice({ title, icon, member, text, confirm, onConfirm, onClose }: {
  title: string; icon: 'crown' | 'demote'; member: BureauMember; text: ReactNode; confirm: string;
  onConfirm: (roleId: number) => Promise<boolean>; onClose: () => void;
}) {
  const { t } = useI18n();
  const lookups = useLookups();
  const plain = lookups.list('bureau-member-roles').filter((r) => !r.is_head).sort((a, b) => a.id - b.id);
  const [role, setRole] = useState(String(plain[0]?.id ?? ''));
  const [busy, setBusy] = useState(false);
  return (
    <Dialog title={title} icon={icon === 'crown' ? 'crown' : 'demote'} iconTone="amber" width={480} onClose={onClose}
      footer={<><span className="grow" /><Button onClick={onClose}>{t('cancel')}</Button>
        <Button variant="primary" icon="check" busy={busy} disabled={!role} onClick={() => void (async () => {
          setBusy(true);
          if (await onConfirm(Number(role))) onClose();
          setBusy(false);
        })()}>{confirm}</Button></>}>
      {text}
      <div style={{ marginTop: 12 }}>
        <LookupPicker label={`${t('newRole')} · ${member.engineer?.full_name ?? ''}`} required type="bureau-member-roles" value={role} onValue={setRole} filter={(r) => !r.is_head} />
      </div>
    </Dialog>
  );
}

/** Shown before a current Head of Department is removed: the field loses its head. */
function HeadWarning({ m }: { m: BureauMember }) {
  const { t } = useI18n();
  const lookups = useLookups();
  const field = lookups.label('fields', m.engineer?.field_id);
  return (
    <div className="warn-box" role="alert">
      <Icon name="alert" size={18} />
      <div>
        <b>{t('removeHeadTitle')}{field ? ` (${field})` : ''}</b>
        <div>{t('removeHeadText')}</div>
      </div>
    </div>
  );
}

function EndDialog({ m, onConfirm, onClose }: { m: BureauMember; onConfirm: (left: string, note: string) => Promise<boolean>; onClose: () => void }) {
  const { t } = useI18n();
  const [left, setLeft] = useState(today());
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  return (
    <Dialog title={t('endMembership')} icon="leave" iconTone="amber" width={480} onClose={onClose}
      footer={<><span className="grow" /><Button onClick={onClose}>{t('cancel')}</Button>
        <Button variant="primary" icon="check" busy={busy} disabled={!left} onClick={() => void (async () => {
          setBusy(true);
          if (await onConfirm(left, note)) onClose();
          setBusy(false);
        })()}>{t('endMembership')}</Button></>}>
      <MemberCard m={m} />
      {m.is_head && m.current && <HeadWarning m={m} />}
      <p className="muted small" style={{ margin: '10px 0 12px' }}>{t('endMembershipText')}</p>
      <div className="form-grid cols-2">
        <DateField label={t('leavingDate')} required value={left} onValue={setLeft} />
        <span />
        <TextArea label={t('note')} value={note} onValue={setNote} fieldClass="span-2" />
      </div>
    </Dialog>
  );
}

/** Add or change a membership. From the Bureau engineers screen the bureau is chosen here too. */
function MemberDialog({ member, bureau: fixedBureau, onSaved, onClose }: {
  member: BureauMember | null; bureau: BureauRef | null; onSaved: (bureauId: number) => Promise<void>; onClose: () => void;
}) {
  const { t } = useI18n();
  const { can } = useAuth();
  const lookups = useLookups();
  const toast = useToast();
  const [bureauId, setBureauId] = useState<number | null>(member?.bureau_id ?? fixedBureau?.id ?? null);
  const [bureau, setBureau] = useState<BureauRef | null>(member?.bureau ?? fixedBureau);
  const [engineerId, setEngineerId] = useState<number | null>(member?.engineer_id ?? null);
  const [engineer, setEngineer] = useState<EngineerRef | null>(member?.engineer ?? null);
  const [role, setRole] = useState(member ? String(member.role_id) : '');
  const [work, setWork] = useState(member?.work_time_id ? String(member.work_time_id) : '');
  const [joined, setJoined] = useState(member?.joined_on ?? today());
  const [left, setLeft] = useState(member?.left_on ?? '');
  const [note, setNote] = useState(member?.note ?? '');
  const [demoteTo, setDemoteTo] = useState('');
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const manage = can('bureaus.members');
  const askBureau = !member && !fixedBureau;

  // The engineer's own field and work type, shown so staff do not mix them with the membership.
  const profile = useQuery({
    queryKey: ['engineer', engineerId],
    queryFn: () => api.get<Single<Engineer>>(`/engineers/${engineerId}`).then((r) => r.data),
    enabled: !!engineerId && can('engineers.view'),
  });
  const p = profile.data;
  // Supervision staff of another bureau cannot become a member here until their contract ends.
  const check = useStaffCheck(member ? null : engineerId, bureauId);
  const refused = check?.state === 'staff_elsewhere';

  const save = async () => {
    if (!bureauId) return setErrors({ bureau_id: t('required') });
    setBusy(true);
    try {
      const body = {
        engineer_id: engineerId, role_id: role ? Number(role) : null, work_time_id: work ? Number(work) : null,
        joined_on: joined || null, left_on: left || null, note: note || null,
        ...(demoteTo ? { demote_to_role_id: Number(demoteTo) } : {}),
      };
      if (member) await api.put(`/bureaus/${bureauId}/members/${member.id}`, body);
      else await api.post(`/bureaus/${bureauId}/members`, body);
      await onSaved(bureauId);
      toast(t('saved'));
      onClose();
    } catch (e) {
      if (e instanceof ApiError && e.status === 422) {
        const found: Record<string, string> = {};
        for (const key of Object.keys(e.errors)) {
          const msg = e.field(key) ?? '';
          found[key] = key === 'role_id' && /field/i.test(msg) ? t('fieldNotInBureau') : key === 'demote_to_role_id' ? msg : fieldError(msg, t);
        }
        setErrors(found);
      } else toast(e instanceof ApiError ? e.message : t('error'), 'bad');
    } finally {
      setBusy(false);
    }
  };

  const isHead = lookups.list('bureau-member-roles').find((r) => String(r.id) === role)?.is_head ?? false;

  return (
    <Dialog
      title={member ? t('editMember') : t('addMember')}
      subtitle={member?.engineer ? <span className="row" style={{ gap: 6 }}>{member.engineer.full_name}{member.is_head && <HeadChip />}</span> : undefined}
      icon={member ? 'user' : 'userplus'}
      width={600}
      closeOnOverlay={false}
      onClose={onClose}
      footer={
        <>
          <span className="grow" />
          <Button onClick={onClose}>{t('cancel')}</Button>
          {manage && <Button variant="primary" icon="check" busy={busy} disabled={refused} onClick={() => void save()}>{t('save')}</Button>}
        </>
      }
    >
      <div className="form-grid cols-2">
        {askBureau && <BureauSearch label={t('bureau')} required value={bureauId} shown={bureau} onValue={(id, ref) => { setBureauId(id); setBureau(ref); }} error={errors.bureau_id} fieldClass="span-2" />}
        <EngineerSearch label={t('engineer')} required value={engineerId} shown={engineer} onValue={(id, ref) => { setEngineerId(id); setEngineer(ref); }} error={errors.engineer_id} fieldClass="span-2" disabled={!!member || !manage} />
        {engineerId && (
          <div className="span-2 info-strip">
            {profile.isLoading ? <Spinner size={14} /> : p ? (
              <>
                <span><span className="muted">{t('engineerField')}:</span> <b>{lookups.label('fields', p.field_id) || '—'}</b>{p.sub_field_id ? <span className="muted"> · {lookups.label('fields', p.sub_field_id)}</span> : null}</span>
                <span title={t('engineerWorkTypeHint')}><span className="muted">{t('engineerWorkType')}:</span> <b>{lookups.label('work-types', p.work_type_id) || '—'}</b></span>
                {p.deceased && <Chip tone="bad">{t('deceasedShort')}</Chip>}
              </>
            ) : null}
          </div>
        )}
        {check && refused && <StaffCheckCard check={check} />}
        <LookupPicker label={t('role')} required type="bureau-member-roles" value={role} onValue={(v) => { setRole(v); setErrors(({ role_id: _, ...rest }) => rest); }} error={errors.role_id} disabled={!manage} />
        <LookupPicker label={t('workTime')} type="work-times" value={work} onValue={setWork} error={errors.work_time_id} disabled={!manage} />
        {(errors.demote_to_role_id || demoteTo) && isHead && (
          <div className="span-2 dup-box" role="status">
            <span className="row"><Icon name="crown" size={16} /><b>{t('replaceHeadTitle')}</b></span>
            <span className="small">{errors.demote_to_role_id}</span>
            <div style={{ maxWidth: 280 }}>
              <LookupPicker label={t('newRole')} required type="bureau-member-roles" value={demoteTo} onValue={setDemoteTo} filter={(r) => !r.is_head} />
            </div>
          </div>
        )}
        <DateField label={t('joinedOn')} value={joined} onValue={setJoined} error={errors.joined_on} disabled={!manage} />
        {member ? <DateField label={t('leftOn')} value={left} onValue={setLeft} error={errors.left_on} disabled={!manage} /> : <span />}
        <TextArea label={t('note')} value={note} onValue={setNote} fieldClass="span-2" readOnly={!manage} />
      </div>
      {member && <p className="muted small" style={{ margin: '10px 0 0' }}>{t('leftOnHelp')}</p>}
    </Dialog>
  );
}
