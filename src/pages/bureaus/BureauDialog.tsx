import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { ApiError, api, type Single } from '../../lib/api';
import { useAuth } from '../../lib/auth';
import { useI18n, type Key } from '../../lib/i18n';
import { useLookups } from '../../lib/lookups';
import { useSettings } from '../../lib/settings';
import { LoadFailed, useConnectionFailBox } from '../../ui/connection';
import { fieldError } from '../../lib/errors';
import type { Bureau, BureauMember, EngineerRef } from '../../lib/types';
import { Button, Chip, TextArea, TextField } from '../../ui/controls';
import { EngineerSearch } from '../../ui/SearchBoxes';
import { Icon, type IconName } from '../../ui/Icon';
import { NavItem } from '../../ui/layout';
import { LookupPicker } from '../../ui/LookupPicker';
import { Dialog, SectionTitle, SideLayout, useToast, MessageBox } from '../../ui/popups';
import { ChooseHead, FieldHeads, useMemberActions } from './members';
import { DocumentsSection } from '../documents/FileManager';
import { BureauStatusSection, StatusChip, useBureauStatus, useMayChangeStatus } from './status/BureauStatus';
import { useStatusKinds } from './status/data';
import { BureauStaff, useStaffText } from '../projects/Staff';
import { BureauMembers, BureauPayments, BureauProjects, BureauSubscriptions } from './BureauParts';

/* ---- Opening the dialog from anywhere ----------------------------------- */

export type BureauSection = 'general' | 'owner' | 'fields' | 'members' | 'staff' | 'subscriptions' | 'projects' | 'payments' | 'documents' | 'status';
type Target = { id: number | 'new'; section?: BureauSection; n: number };
type Opener = (id: number | 'new', section?: BureauSection) => void;
const BureauDialogContext = createContext<Opener>(() => {});

/** Lets any screen open the bureau dialog: `useBureauDialog()(id, 'members')` or `('new')`. */
export function useBureauDialog() {
  return useContext(BureauDialogContext);
}

export function BureauDialogProvider({ children }: { children: ReactNode }) {
  const [target, setTarget] = useState<Target | null>(null);
  const open = useCallback<Opener>((id, section) => setTarget((t) => ({ id, section, n: (t?.n ?? 0) + 1 })), []);
  return (
    <BureauDialogContext.Provider value={open}>
      {children}
      {target && <BureauDialog key={target.n} id={target.id} first={target.section} onOpen={open} onClose={() => setTarget(null)} />}
    </BureauDialogContext.Provider>
  );
}

/* ---- Form values -------------------------------------------------------- */

/** Heads are not part of the form: they come from the members (see FieldHeads). */
type FieldRow = { field_id: number };
type Values = {
  keu_id: string; name: string; type_id: string; status_id: string; branch_id: string;
  phone: string; email: string; address: string; note: string;
  owner_engineer_id: number | null; owner: EngineerRef | null;
  fields: FieldRow[];
};
const EMPTY: Values = {
  keu_id: '', name: '', type_id: '', status_id: '1', branch_id: '', phone: '', email: '', address: '', note: '',
  owner_engineer_id: null, owner: null, fields: [],
};

function toValues(b: Bureau): Values {
  return {
    keu_id: String(b.keu_id), name: b.name, type_id: String(b.type_id), status_id: String(b.status_id),
    branch_id: b.branch_id ? String(b.branch_id) : '', phone: b.phone ?? '', email: b.email ?? '', address: b.address ?? '', note: b.note ?? '',
    owner_engineer_id: b.owner_engineer_id, owner: b.owner,
    fields: b.fields.map((f) => ({ field_id: f.field_id })),
  };
}

function toPayload(v: Values) {
  const num = (s: string) => (s === '' ? null : Number(s));
  return {
    keu_id: num(v.keu_id), name: v.name, type_id: num(v.type_id), status_id: num(v.status_id), branch_id: num(v.branch_id),
    phone: v.phone || null, email: v.email || null, address: v.address || null, note: v.note || null,
    owner_engineer_id: v.owner_engineer_id,
    fields: v.fields.map((f) => ({ field_id: f.field_id })),
  };
}

/** The form sections; the rest (members, subscriptions, …) save on their own and show once the bureau exists. */
const FORM_SECTIONS: { key: BureauSection; label: Key; icon: IconName; hint: Key; fields: string[] }[] = [
  { key: 'general', label: 'general', icon: 'building', hint: 'bureauGeneralHint', fields: ['keu_id', 'name', 'type_id', 'status_id', 'branch_id', 'phone', 'email', 'address', 'note'] },
  { key: 'owner', label: 'owner', icon: 'user', hint: 'ownerHint', fields: ['owner_engineer_id'] },
  { key: 'fields', label: 'fields', icon: 'grad', hint: 'bureauFieldsHint', fields: ['fields'] },
];
const RECORD_SECTIONS: { key: BureauSection; label: Key; icon: IconName; hint: Key; permission?: string }[] = [
  { key: 'members', label: 'members', icon: 'users', hint: 'membersHint' },
  { key: 'staff', label: 'projectStaff', icon: 'userplus', hint: 'projectStaffHint', permission: 'supervision.view' },
  { key: 'status', label: 'status', icon: 'pause', hint: 'bureauGeneralHint' },
  { key: 'subscriptions', label: 'subscriptions', icon: 'calendar', hint: 'subscriptionsHint' },
  { key: 'projects', label: 'supervisionProjects', icon: 'project', hint: 'projectsHint', permission: 'supervision.view' },
  { key: 'payments', label: 'payments', icon: 'money', hint: 'bureauPaymentsHint', permission: 'payments.bureaus.view' },
  { key: 'documents', label: 'documents', icon: 'folder', hint: 'documentsHint', permission: 'documents.bureaus.view' },
];
function sectionOf(field: string): BureauSection {
  const head = field.split('.')[0];
  return FORM_SECTIONS.find((s) => s.fields.includes(head))?.key ?? 'general';
}

function BureauDialog({ id, first, onOpen, onClose }: { id: number | 'new'; first?: BureauSection; onOpen: Opener; onClose: () => void }) {
  const isNew = id === 'new';
  const bureauId = isNew ? 0 : id;
  const { t, number, lang } = useI18n();
  const { can } = useAuth();
  const lookups = useLookups();
  const toast = useToast();
  const [failBox, showFailBox] = useConnectionFailBox();
  const queryClient = useQueryClient();
  const mainRef = useRef<HTMLDivElement>(null);
  const editable = isNew ? can('bureaus.create') : can('bureaus.edit');
  const { confirmUnsaved } = useSettings();

  const [values, setValues] = useState<Values>(EMPTY);
  const [initial, setInitial] = useState<Values>(EMPTY);
  const initialRef = useRef<Values>(EMPTY);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState(false);
  const [section, setSection] = useState<BureauSection>(first ?? 'general');
  const [confirm, setConfirm] = useState<'close' | 'delete' | null>(null);
  const [removingField, setRemovingField] = useState<number | null>(null);
  const [choosingHead, setChoosingHead] = useState<number | null>(null);
  const memberActions = useMemberActions();
  const st = useStaffText();
  const sw = (ku: string, en: string) => (lang === 'ku' ? ku : en);
  const changeStatus = useBureauStatus();
  const mayChange = useMayChangeStatus();
  const kinds = useStatusKinds();

  const bureau = useQuery({
    queryKey: ['bureau', bureauId],
    queryFn: () => api.get<Single<Bureau>>(`/bureaus/${bureauId}`).then((r) => r.data),
    enabled: !isNew,
  });
  const nextId = useQuery({
    queryKey: ['bureaus', 'next-keu-id'],
    queryFn: () => api.get<Single<{ keu_id: number }>>('/bureaus/next-keu-id').then((r) => r.data.keu_id),
    enabled: isNew && can('bureaus.create'),
    staleTime: 0,
  });
  useEffect(() => {
    if (bureau.data) {
      // Member changes (a new head, …) refetch the bureau: keep what the user is typing.
      const v = toValues(bureau.data);
      const before = JSON.stringify(initialRef.current);
      // The status is changed in its own window, so an open form follows it.
      const status = initialRef.current.status_id;
      setValues((prev) => (JSON.stringify(prev) === before ? v : prev.status_id === status ? { ...prev, status_id: v.status_id } : prev));
      setInitial(v);
      initialRef.current = v;
    }
  }, [bureau.data]);
  useEffect(() => {
    if (isNew && nextId.data && values.keu_id === '') {
      setValues((v) => ({ ...v, keu_id: String(nextId.data) }));
      setInitial((v) => ({ ...v, keu_id: String(nextId.data) }));
    }
  }, [isNew, nextId.data, values.keu_id]);
  useEffect(() => {
    mainRef.current?.scrollTo({ top: 0 });
  }, [section]);

  const dirty = useMemo(() => JSON.stringify(values) !== JSON.stringify(initial), [values, initial]);
  const set = <K extends keyof Values>(key: K) => (value: Values[K]) => {
    setValues((v) => ({ ...v, [key]: value }));
    if (errors[key]) setErrors(({ [key]: _, ...rest }) => rest);
  };
  const err = (key: string) => errors[key];
  const errorsIn = (s: BureauSection) => Object.keys(errors).filter((k) => errors[k] && sectionOf(k) === s).length;
  const errorCount = Object.values(errors).filter(Boolean).length;
  const requestClose = () => (dirty && editable && confirmUnsaved ? setConfirm('close') : onClose());

  const save = async (thenNew = false) => {
    if (!editable || saving) return;
    setSaving(true);
    try {
      const payload = toPayload(values);
      const saved = isNew
        ? await api.post<Single<Bureau>>('/bureaus', payload)
        : await api.put<Single<Bureau>>(`/bureaus/${bureauId}`, payload);
      await queryClient.invalidateQueries({ queryKey: ['bureaus'] });
      queryClient.setQueryData(['bureau', saved.data.id], saved.data);
      toast(`${t('saved')}: ${saved.data.keu_id} · ${saved.data.name}`);
      if (thenNew) onOpen('new');
      else if (isNew) onOpen(saved.data.id, 'members');
      else onClose();
    } catch (e) {
      if (e instanceof ApiError && e.status === 422) {
        const found: Record<string, string> = {};
        for (const key of Object.keys(e.errors)) found[key] = fieldError(e.field(key) ?? '', t);
        setErrors(found);
        const firstKey = Object.keys(found)[0];
        if (firstKey) setSection(sectionOf(firstKey));
        toast(t('fixErrors'), 'bad');
      } else if (!showFailBox(e, 'save', () => void save(thenNew))) {
        toast(e instanceof ApiError ? e.message : t('error'), 'bad');
      }
    } finally {
      setSaving(false);
    }
  };

  const remove = async () => {
    try {
      await api.delete(`/bureaus/${bureauId}`);
      await queryClient.invalidateQueries({ queryKey: ['bureaus'] });
      toast(t('deleted'));
      onClose();
    } catch (e) {
      setConfirm(null);
      if (!showFailBox(e, 'delete', () => void remove())) toast(e instanceof ApiError ? e.message : t('error'), 'bad');
    }
  };

  const onKeyDown = (e: React.KeyboardEvent) => {
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') {
      e.preventDefault();
      void save();
    }
  };

  const members = useQuery({
    queryKey: ['bureau', bureauId, 'members'],
    queryFn: () => api.get<Single<BureauMember[]>>(`/bureaus/${bureauId}/members`).then((r) => r.data),
    enabled: !isNew && section === 'fields',
  });
  const inField = (fieldId: number) => (members.data ?? []).filter((m) => m.current && m.engineer?.field_id === fieldId).length;
  const savedField = (fieldId: number) => b?.fields.find((f) => f.field_id === fieldId);
  const dropField = (fieldId: number) => set('fields')(values.fields.filter((x) => x.field_id !== fieldId));

  const ro = !editable;
  const loading = !isNew && bureau.isLoading;
  const b = bureau.data;
  const formSection = FORM_SECTIONS.find((s) => s.key === section);
  const recordSection = RECORD_SECTIONS.find((s) => s.key === section);
  const ownerMissing = !isNew && !!b && values.owner_engineer_id === null;

  const subtitle = (
    <span className="row" style={{ gap: 6, flexWrap: 'wrap', marginTop: 2 }}>
      <span>{t('bureauNo')} {values.keu_id || '—'}</span>
      {(isNew || b) && values.status_id && <StatusChip id={Number(values.status_id)} />}
      {ownerMissing && <Chip tone="warn">{t('ownerNotLinkedShort')}</Chip>}
      {dirty && <Chip tone="warn">{t('unsaved')}</Chip>}
      {ro && <Chip tone="info">{t('readOnly')}</Chip>}
    </span>
  );

  const isForm = formSection !== undefined;
  const footer = (
    <>
      {!isNew && !!b && can('bureaus.delete') && <Button variant="danger" icon="trash" onClick={() => setConfirm('delete')}>{t('delete')}</Button>}
      {errorCount > 0 && (
        <span className="row small" style={{ color: 'var(--c-red)' }}>
          <Icon name="alert" size={16} />
          {number(errorCount)} {t('errorsToFix')}
        </span>
      )}
      <span className="grow" />
      {!isForm && <span className="muted small">{t('savedRightAway')}</span>}
      {isForm && b && <span className="muted small">{t('lastChange')}: <span className="ltr">{b.updated_at ?? b.created_at}</span></span>}
      <Button onClick={requestClose}>{editable && isForm ? t('cancel') : t('close')}</Button>
      {editable && isForm && isNew && <Button onClick={() => void save(true)} disabled={saving}>{t('saveAndNew')}</Button>}
      {editable && isForm && <Button variant="primary" icon="check" shortcut="Ctrl+S" busy={saving} disabled={loading || !dirty} onClick={() => void save()}>{t('save')}</Button>}
    </>
  );


  return (
    <Dialog
      title={values.name || (isNew ? t('addBureau') : b?.name ?? t('bureau'))}
      subtitle={subtitle}
      icon="building"
      iconTone="violet"
      width={1100}
      height={720}
      bare
      closeOnOverlay={false}
      onKeyDown={onKeyDown}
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
              const warn = (s.key === 'owner' && ownerMissing) || (s.key === 'fields' && !!b?.needs_head && b.fields.some((f) => f.heads.length === 0));
              return (
                <NavItem key={s.key} icon={s.icon} label={t(s.label)} active={section === s.key} onClick={() => setSection(s.key)}
                  count={n > 0 ? <Chip tone="bad">{n}</Chip> : warn ? <Icon name="alert" size={14} className="c-amber" /> : s.key === 'fields' && values.fields.length > 0 ? <span className="muted small">{values.fields.length}</span> : undefined} />
              );
            })}
            {!isNew && (
              <>
                <div className="nav-sep" />
                {RECORD_SECTIONS.filter((s) => !s.permission || can(s.permission)).map((s) => (
                  <NavItem key={s.key} icon={s.icon} label={t(s.label)} active={section === s.key} onClick={() => setSection(s.key)}
                    count={s.key === 'members' && b ? <span className="muted small">{b.members_count}</span> : undefined} />
                ))}
              </>
            )}
          </>
        }
      >
        {/* Only when there is nothing to show: a failed refresh of a loaded record keeps the form usable. */}
        {bureau.error && !bureau.data && <LoadFailed error={bureau.error} onRetry={() => void bureau.refetch()} onClose={onClose} />}
        {loading && <div className="form-loading" role="status"><span className="spinner" style={{ width: 14, height: 14 }} />{t('loading')}</div>}
        {/* The form shows at once, locked, and fills in when the record arrives (Khalat, 2026-12-15). */}
        <fieldset className="form-fieldset" disabled={loading || (!!bureau.error && !bureau.data)}>
        {recordSection ? (
          <>
            <SectionTitle icon={recordSection.icon} title={t(recordSection.label)} hint={recordSection.key === 'status' ? sw('کارا، هەڵپەسێردراو، سڕکراو، ڕاگیراو یان داخراو، لەگەڵ ماوەکان', 'Active, on hold, frozen, suspended or closed, with their dates') : recordSection.key === 'staff' ? st('hint') : t(recordSection.hint)} />
            {section === 'status' && <BureauStatusSection bureauId={bureauId} />}
            {section === 'members' && <BureauMembers bureauId={bureauId} />}
            {section === 'staff' && <BureauStaff bureauId={bureauId} />}
            {section === 'subscriptions' && <BureauSubscriptions bureauId={bureauId} />}
            {section === 'projects' && <BureauProjects bureauId={bureauId} />}
            {section === 'payments' && <BureauPayments bureauId={bureauId} />}
            {section === 'documents' && b && <DocumentsSection owner={{ owner: 'bureau', id: bureauId, name: b.name, no: b.keu_id }} />}
          </>
        ) : (
          <>
            {formSection && <SectionTitle icon={formSection.icon} title={t(formSection.label)} hint={t(formSection.hint)} />}
            {section === 'general' && (
              <div className="form-grid cols-2">
                <TextField label={t('bureauNo')} required value={values.keu_id} onValue={(v) => set('keu_id')(v.replace(/\D/g, ''))} error={err('keu_id')} ltr readOnly={ro} hint={isNew ? t('keuIdHint') : undefined} />
                <TextField label={t('bureauName')} required value={values.name} onValue={set('name')} error={err('name')} readOnly={ro} />
                <LookupPicker label={t('type')} required type="bureau-types" value={values.type_id} onValue={set('type_id')} error={err('type_id')} disabled={ro} />
                {/* Active and statuses staff added are chosen here; hold, freeze, suspend and close have their own window. */}
                {isNew || (kinds.custom && kinds.free(b?.status_id)) ? (
                  <div className="row" style={{ gap: 8, alignItems: 'flex-end' }}>
                    <LookupPicker label={t('status')} required type="bureau-statuses" value={values.status_id} onValue={set('status_id')} error={err('status_id')} disabled={ro} filter={(e) => !e.kind || e.kind === 'active'} fieldClass="grow" />
                    {!isNew && !ro && <Button icon="edit" onClick={() => changeStatus(bureauId)}>{sw('گۆڕینی دۆخ', 'Change status')}</Button>}
                  </div>
                ) : (
                  <div className="field"><label>{t('status')}</label>
                    <div className="row" style={{ gap: 8, height: 32 }}>
                      <StatusChip id={Number(values.status_id)} />
                      <span className="grow" />
                      {mayChange(Number(values.status_id)) && <Button icon="edit" onClick={() => changeStatus(bureauId)}>{kinds.kindOf(Number(values.status_id)) === 'closed' ? sw('کردنەوەی نووسینگە', 'Open again') : sw('گۆڕینی دۆخ', 'Change status')}</Button>}
                    </div>
                  </div>
                )}
                <LookupPicker label={t('branch')} type="branches" value={values.branch_id} onValue={set('branch_id')} error={err('branch_id')} disabled={ro} />
                <TextField label={t('phone')} value={values.phone} onValue={set('phone')} error={err('phone')} ltr readOnly={ro} />
                <TextField label={t('emailAddress')} value={values.email} onValue={set('email')} error={err('email')} ltr readOnly={ro} />
                <TextField label={t('address')} value={values.address} onValue={set('address')} error={err('address')} readOnly={ro} />
                <TextArea label={t('note')} value={values.note} onValue={set('note')} error={err('note')} readOnly={ro} fieldClass="span-2" />
              </div>
            )}
            {section === 'owner' && (
              <div className="col" style={{ gap: 14 }}>
                {ownerMissing && b?.owner_name && (
                  <div className="dup-box" role="status">
                    <span className="row"><Icon name="alert" size={16} /><b>{t('ownerNotLinked')}</b></span>
                    <span>{t('oldOwnerName')}: <b>{b.owner_name}</b></span>
                    <span className="muted small">{t('ownerLinkHelp')}</span>
                  </div>
                )}
                <div className="form-grid cols-2">
                  <EngineerSearch label={t('ownerEngineer')} required value={values.owner_engineer_id} shown={values.owner} suggest={b?.owner_name?.split(/\s+/).slice(0, 2).join(' ')}
                    onValue={(eid, ref) => { setValues((v) => ({ ...v, owner_engineer_id: eid, owner: ref })); setErrors(({ owner_engineer_id: _, ...rest }) => rest); }}
                    error={err('owner_engineer_id')} disabled={ro} fieldClass="span-2" />
                </div>
                {values.owner && (
                  <div className="owner-card">
                    <span className="avatar" style={{ width: 40, height: 40 }}>{values.owner.full_name.slice(0, 1)}</span>
                    <div className="col grow">
                      <b>{values.owner.full_name}</b>
                      <span className="muted small">KEU {values.owner.keu_id}</span>
                    </div>
                  </div>
                )}
              </div>
            )}
            {section === 'fields' && (
              <div className="col" style={{ gap: 10 }}>
                <p className="muted small" style={{ margin: 0 }}><Icon name="crown" size={12} /> {t('headSetInMembers')}</p>
                {err('fields') && <div className="small" style={{ color: 'var(--c-red)' }}>{err('fields')}</div>}
                {values.fields.length === 0 && <div className="empty" style={{ padding: 18 }}>{t('noFieldsYet')}</div>}
                {values.fields.map((row) => {
                  const saved = savedField(row.field_id);
                  const n = inField(row.field_id);
                  return (
                    <div key={row.field_id} className="field-row on">
                      <span className="field-name"><Icon name="grad" size={16} className="c-blue" />{lookups.label('fields', row.field_id)}</span>
                      <span className="muted small" style={{ whiteSpace: 'nowrap' }}>{members.data ? `${number(n)} ${t('membersInField')}` : ''}</span>
                      <span className="field-head grow">{saved ? <FieldHeads field={saved} optional={!b?.needs_head} /> : <span className="muted small">{t('saveFieldFirst')}</span>}</span>
                      {saved && can('bureaus.members') && (
                        <Button icon="crown" onClick={() => setChoosingHead(row.field_id)}>{saved.heads.length ? t('changeHead') : t('chooseHead')}</Button>
                      )}
                      {!ro && (
                        <button type="button" className="iconbtn" aria-label={t('removeField')} title={t('removeField')}
                          onClick={() => (n > 0 ? setRemovingField(row.field_id) : dropField(row.field_id))}>
                          <Icon name="x" size={16} />
                        </button>
                      )}
                    </div>
                  );
                })}
                {!ro && (
                  <div style={{ maxWidth: 360 }}>
                    <LookupPicker label={t('addField')} type="fields" value="" emptyLabel={t('chooseFieldToAdd')}
                      filter={(f) => !f.parent_id && !values.fields.some((x) => x.field_id === f.id)}
                      onValue={(v) => v && set('fields')([...values.fields, { field_id: Number(v) }])} />
                  </div>
                )}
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
      {removingField !== null && (
        <MessageBox kind="warning" title={t('removeFieldTitle')} width={460} onClose={() => setRemovingField(null)}
          buttons={[{ label: t('removeFieldConfirm'), onClick: () => { dropField(removingField); setRemovingField(null); }, primary: true }, { label: t('cancel'), onClick: () => setRemovingField(null), focus: true }]}>
          <p><b>{lookups.label('fields', removingField)}</b> · {number(inField(removingField))} {t('membersInField')}</p>
          {(savedField(removingField)?.heads.length ?? 0) > 0 && <div style={{ marginTop: 10 }}><FieldHeads field={savedField(removingField)!} /></div>}
          <p>{t('removeFieldText')}</p>
        </MessageBox>
      )}
      {choosingHead !== null && savedField(choosingHead) && (
        <ChooseHead field={savedField(choosingHead)!} members={members.data ?? []}
          onPick={(m) => { setChoosingHead(null); void memberActions.promote(m); }} onClose={() => setChoosingHead(null)} />
      )}
      {memberActions.dialogs}
      {confirm === 'delete' && (
        <MessageBox kind="warning" title={t('deleteBureau')} onClose={() => setConfirm(null)}
          buttons={[{ label: t('delete'), onClick: () => void remove(), primary: true }, { label: t('cancel'), onClick: () => setConfirm(null), focus: true }]}>
          <p>{t('confirmDelete')}</p>
          <p><b>{b?.keu_id} · {b?.name}</b></p>
          <p className="muted small">{t('deleteBureauKeeps')}</p>
        </MessageBox>
      )}
    </Dialog>
  );
}


