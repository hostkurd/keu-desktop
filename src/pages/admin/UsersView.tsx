import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { keepPreviousData, useQuery, useQueryClient } from '@tanstack/react-query';
import { ApiError, api, type Page, type Query, type Single } from '../../lib/api';
import { useAuth } from '../../lib/auth';
import { copyText } from '../../lib/clipboard';
import { fieldError } from '../../lib/errors';
import { useI18n } from '../../lib/i18n';
import { useLookups } from '../../lib/lookups';
import { useSettings } from '../../lib/settings';
import { keys, useShortcut } from '../../shell/docs';
import { Ribbon, RibbonButton, RibbonColumn, RibbonGroup, RibbonSmall } from '../../shell/ribbon';
import { StatusText } from '../../shell/StatusText';
import { Button, Chip, Field, SearchBox, SelectField, Spinner, TextField } from '../../ui/controls';
import { DataTable, type Column } from '../../ui/DataTable';
import { Icon } from '../../ui/Icon';
import { Avatar, FormSection, NavItem, Pager, Pane, PaneTitle, Toolbar } from '../../ui/layout';
import { Dialog, Menu, useMenu, useToast } from '../../ui/popups';
import type { ActivityFocus } from './AdminPage';
import { PermissionSummary, usePermissions, useRoles } from './RolesView';
import { useAdminText } from './text';
import type { StaffUser } from './types';

type StatusFilter = 'all' | 'active' | 'suspended';

/** "2026-12-13 09:41" from an API timestamp. */
export function shortTime(at: string | null): string {
  return at ? at.replace('T', ' ').slice(0, 16) : '';
}

export function UsersView({ nav, onActivity }: { nav: ReactNode; onActivity: (f: ActivityFocus) => void }) {
  const { t, number, name } = useI18n();
  const a = useAdminText();
  const { user: me } = useAuth();
  const lookups = useLookups();
  const { pageSize: PER_PAGE } = useSettings();
  const menu = useMenu();
  const toast = useToast();
  const queryClient = useQueryClient();
  const searchRef = useRef<HTMLInputElement>(null);
  const roles = useRoles();

  const [q, setQ] = useState('');
  const [debouncedQ, setDebouncedQ] = useState('');
  const [status, setStatus] = useState<StatusFilter>('all');
  const [role, setRole] = useState('');
  const [sort, setSort] = useState('full_name');
  const [page, setPage] = useState(1);
  const [selected, setSelected] = useState<number | null>(null);
  const [showFilters, setShowFilters] = useState(true);
  const [showPreview, setShowPreview] = useState(true);
  const [editing, setEditing] = useState<{ user: StaffUser | null; password?: boolean } | null>(null);
  const [suspending, setSuspending] = useState<StaffUser | null>(null);

  useEffect(() => {
    const id = setTimeout(() => setDebouncedQ(q.trim()), 300);
    return () => clearTimeout(id);
  }, [q]);
  useEffect(() => setPage(1), [debouncedQ, status, role, sort]);

  const query: Query = useMemo(() => ({
    q: debouncedQ,
    sort,
    'filter[status]': status === 'all' ? undefined : status === 'active' ? 1 : 0,
    'filter[role]': role || undefined,
  }), [debouncedQ, sort, status, role]);
  const list = useQuery({
    queryKey: ['admin-users', query, page],
    queryFn: () => api.get<Page<StaffUser>>('/users', { ...query, page, per_page: PER_PAGE }),
    placeholderData: keepPreviousData,
  });
  const rows = list.data?.data ?? [];
  const total = list.data?.meta.total ?? 0;
  const chosen = rows.find((r) => r.id === selected) ?? null;
  useEffect(() => {
    if (rows.length > 0 && !rows.some((r) => r.id === selected)) setSelected(rows[0].id);
  }, [rows, selected]);

  const roleName = (u: StaffUser) => name({ name_ku: u.role.name_ku ?? `#${u.role.id}`, name_en: u.role.name_en });
  const isMe = (u: StaffUser) => u.id === me?.id;
  const refresh = () => queryClient.invalidateQueries({ queryKey: ['admin-users'] });

  const setActive = async (u: StaffUser, active: boolean) => {
    try {
      await api.put(`/users/${u.id}`, body(u, { status: active ? 1 : 0 }));
      toast(active ? a('adActive') : a('adSuspended'));
      setSuspending(null);
      await Promise.all([refresh(), queryClient.invalidateQueries({ queryKey: ['admin-roles'] })]);
    } catch (e) {
      toast(e instanceof ApiError ? e.message : t('error'), 'bad');
    }
  };
  const toggle = (u: StaffUser) => (u.status === 1 ? setSuspending(u) : void setActive(u, true));

  const columns: Column<StaffUser>[] = [
    { key: 'name', label: t('fullName'), width: '24%', sort: 'full_name', render: (u) => (
      <span className="row" style={{ gap: 8 }}>
        <Avatar name={u.full_name} size={24} />
        <span>{u.full_name}</span>
        {isMe(u) && <Chip tone="info">{a('adYou')}</Chip>}
      </span>
    ) },
    { key: 'login', label: a('adLogin'), width: '13%', ltr: true, render: (u) => u.login ?? <span className="muted">—</span> },
    { key: 'email', label: a('adEmail'), width: '21%', ltr: true, render: (u) => u.email },
    { key: 'role', label: a('adRole'), width: '15%', render: (u) => <Chip tone={u.role.id === 3 ? 'head' : 'info'}>{roleName(u)}</Chip> },
    { key: 'branch', label: t('branch'), width: '10%', render: (u) => lookups.label('branches', u.branch_id) },
    { key: 'last', label: a('adLastSignIn'), width: '11%', ltr: true, render: (u) => (u.last_sign_in ? shortTime(u.last_sign_in) : <span className="muted">{a('adNever')}</span>) },
    { key: 'status', label: t('status'), width: '8%', render: (u) => (u.status === 1 ? <Chip tone="ok">{a('adActive')}</Chip> : <Chip tone="bad">{a('adSuspended')}</Chip>) },
  ];

  const rowMenu = (u: StaffUser, x: number, y: number) => menu.open({
    x, y, head: u.full_name,
    items: [
      { label: t('openEdit'), icon: 'edit', shortcut: 'Enter', onSelect: () => setEditing({ user: u }) },
      { label: a('adNewPassword'), icon: 'key', onSelect: () => setEditing({ user: u, password: true }) },
      { label: u.status === 1 ? a('adSuspend') : a('adActivate'), icon: u.status === 1 ? 'pause' : 'check', tone: u.status === 1 ? 'red' : 'green', disabled: isMe(u), onSelect: () => toggle(u) },
      { separator: true },
      { label: a('adSeeActivity'), icon: 'clock', onSelect: () => onActivity({ userId: u.id, userName: u.full_name }) },
      { label: a('adCopy') + ' · ' + a('adEmail'), icon: 'copy', tone: 'gray', onSelect: () => { void copyText(u.email); toast(t('copied')); } },
    ],
  });

  useShortcut(keys.ctrl('n'), () => setEditing({ user: null }));
  useShortcut(keys.plain('F5'), () => void list.refetch());
  useShortcut(keys.plain('F2'), () => chosen && setEditing({ user: chosen }), !!chosen);
  useShortcut(keys.ctrl('f'), () => { searchRef.current?.focus(); searchRef.current?.select(); });

  const roleCount = (id: number) => roles.data?.find((r) => r.id === id)?.users;

  return (
    <>
      <Ribbon>
        <RibbonGroup label={a('adUser')}>
          <RibbonButton icon="userplus" label={t('rbAdd')} onClick={() => setEditing({ user: null })} shortcut="Ctrl+N" />
          <RibbonButton icon="edit" label={t('rbEdit')} onClick={() => chosen && setEditing({ user: chosen })} disabled={!chosen} shortcut="Enter" />
          <RibbonButton icon="key" tone="amber" label={a('adRbPassword')} onClick={() => chosen && setEditing({ user: chosen, password: true })} disabled={!chosen} />
          {chosen?.status === 0
            ? <RibbonButton icon="check" tone="green" label={a('adActivate')} onClick={() => chosen && toggle(chosen)} />
            : <RibbonButton icon="pause" tone="red" label={a('adSuspend')} onClick={() => chosen && toggle(chosen)} disabled={!chosen || isMe(chosen)} />}
        </RibbonGroup>
        <RibbonGroup label={a('adActivity')}>
          <RibbonButton icon="clock" label={a('adSeeActivity')} onClick={() => chosen && onActivity({ userId: chosen.id, userName: chosen.full_name })} disabled={!chosen} />
        </RibbonGroup>
        <RibbonGroup label={t('data')}>
          <RibbonButton icon="refresh" label={t('rbRefresh')} onClick={() => void list.refetch()} shortcut="F5" />
        </RibbonGroup>
        <RibbonGroup label={t('view')}>
          <RibbonColumn>
            <RibbonSmall icon="filter" tone="blue" label={t('rbFilters')} pressed={showFilters} onClick={() => setShowFilters(!showFilters)} />
            <RibbonSmall icon="eye" tone="blue" label={t('rbPreview')} pressed={showPreview} onClick={() => setShowPreview(!showPreview)} />
          </RibbonColumn>
        </RibbonGroup>
      </Ribbon>
      <StatusText>{number(total)} {a('adUsersWord')}{chosen ? ` · ${t('selected')}: ${chosen.full_name}` : ''}</StatusText>

      {showFilters && (
        <Pane width={236}>
          {nav}
          <PaneTitle>{t('status')}</PaneTitle>
          <div style={{ padding: '0 6px' }} className="col">
            <NavItem icon="users" label={a('adAllUsers')} active={status === 'all'} onClick={() => setStatus('all')} />
            <NavItem icon="check" label={a('adActive')} active={status === 'active'} onClick={() => setStatus('active')} />
            <NavItem icon="pause" label={a('adSuspended')} active={status === 'suspended'} onClick={() => setStatus('suspended')} />
          </div>
          <PaneTitle>{a('adRoles')}</PaneTitle>
          <div style={{ padding: '0 6px 12px' }} className="col">
            <NavItem icon="shield" label={a('adAllRoles')} active={role === ''} onClick={() => setRole('')} />
            {(roles.data ?? []).filter((r) => r.can_sign_in).map((r) => (
              <NavItem key={r.id} icon="tag" label={name(r)} count={number(roleCount(r.id) ?? 0)} active={role === String(r.id)} onClick={() => setRole(String(r.id))} />
            ))}
          </div>
        </Pane>
      )}

      <div className="col grow">
        <Toolbar>
          <SearchBox value={q} onValue={setQ} placeholder={`${a('adSearchUsers')}  (Ctrl+F)`} width={340} inputRef={searchRef} />
          <span className="grow" />
          {list.isFetching && <Spinner size={16} />}
          <span className="muted small">{number(total)} {t('results')}</span>
        </Toolbar>
        <DataTable
          label={a('adUsers')}
          columns={columns}
          rows={rows}
          rowKey={(u) => u.id}
          selected={selected}
          onSelect={(u) => setSelected(u.id)}
          onOpen={(u) => setEditing({ user: u })}
          onContextMenu={rowMenu}
          sort={sort}
          onSort={setSort}
          loading={list.isLoading}
          dim={(u) => u.status === 0}
          empty={t('noResults')}
        />
        <Pager page={page} lastPage={list.data?.meta.last_page ?? 1} perPage={PER_PAGE} total={total} onPage={setPage} />
      </div>

      {showPreview && (
        <Pane width={300} side="end">
          {chosen ? <UserPreview user={chosen} roleName={roleName(chosen)} onEdit={() => setEditing({ user: chosen })} onActivity={() => onActivity({ userId: chosen.id, userName: chosen.full_name })} /> : <div className="empty">{t('selectARow')}</div>}
        </Pane>
      )}

      <Menu state={menu.state} onClose={menu.close} />
      {editing && <UserDialog user={editing.user} passwordOnly={editing.password} onSaved={refresh} onClose={() => setEditing(null)} />}
      {suspending && (
        <Dialog title={a('adSuspendTitle')} icon="pause" iconTone="red" width={460} onClose={() => setSuspending(null)}
          footer={<><span className="grow" /><Button onClick={() => setSuspending(null)}>{t('cancel')}</Button><Button variant="danger" icon="pause" onClick={() => void setActive(suspending, false)}>{a('adSuspend')}</Button></>}>
          <p style={{ margin: 0 }}><b>{suspending.full_name}</b> <span className="muted ltr">{suspending.email}</span></p>
          <p style={{ margin: '10px 0 0' }}>{a('adSuspendText')}</p>
        </Dialog>
      )}
    </>
  );
}

/** The whole user form for PUT /users/{id}, with some values changed. */
function body(u: StaffUser, change: Record<string, unknown> = {}) {
  return {
    full_name: u.full_name, login: u.login, email: u.email, role: u.role.id, status: u.status,
    branch_id: u.branch_id, job_title: u.job_title, phone: u.phone, ...change,
  };
}

function UserPreview({ user, roleName, onEdit, onActivity }: { user: StaffUser; roleName: string; onEdit: () => void; onActivity: () => void }) {
  const { t } = useI18n();
  const a = useAdminText();
  const lookups = useLookups();
  const roles = useRoles();
  const role = roles.data?.find((r) => r.id === user.role.id);
  const facts: [string, ReactNode][] = [
    [a('adLogin'), user.login && <span className="ltr">{user.login}</span>],
    [a('adEmail'), <span className="ltr">{user.email}</span>],
    [t('phone'), user.phone && <span className="ltr">{user.phone}</span>],
    [a('adJobTitle'), user.job_title],
    [t('branch'), lookups.label('branches', user.branch_id)],
    [a('adLastSignIn'), user.last_sign_in ? <span className="ltr">{shortTime(user.last_sign_in)}</span> : a('adNever')],
  ];
  return (
    <>
      <div className="col" style={{ padding: '20px 18px 14px', alignItems: 'center', gap: 8, borderBottom: '1px solid var(--line-2)' }}>
        <Avatar name={user.full_name} size={56} />
        <div style={{ fontSize: 15, fontWeight: 700, textAlign: 'center' }}>{user.full_name}</div>
        <div className="row" style={{ gap: 6 }}>
          <Chip tone={user.role.id === 3 ? 'head' : 'info'}>{roleName}</Chip>
          {user.status === 1 ? <Chip tone="ok">{a('adActive')}</Chip> : <Chip tone="bad">{a('adSuspended')}</Chip>}
        </div>
      </div>
      <dl style={{ margin: 0, padding: '12px 18px', display: 'grid', gridTemplateColumns: '112px minmax(0, 1fr)', gap: '9px 10px', fontSize: 12.5 }}>
        {facts.map(([k, v]) => (
          <div key={k} style={{ display: 'contents' }}>
            <dt className="muted">{k}</dt>
            <dd style={{ margin: 0, minWidth: 0, overflowWrap: 'anywhere' }}>{v || '—'}</dd>
          </div>
        ))}
      </dl>
      {role && (
        <div style={{ margin: '0 18px', padding: 12, border: '1px solid var(--line)', borderRadius: 8, fontSize: 12.5 }}>
          <b>{a('adWhatRoleCan')}</b>
          <PermissionSummary role={role} />
        </div>
      )}
      <div style={{ padding: '14px 18px 18px', display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: 8 }}>
        <Button variant="primary" icon="edit" onClick={onEdit}>{t('rbEdit')}</Button>
        <Button icon="clock" onClick={onActivity}>{a('adSeeActivity')}</Button>
      </div>
    </>
  );
}

/** A readable random password: no look-alike letters (l, 1, O, 0). */
function makePassword(): string {
  const chars = 'abcdefghijkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  const bytes = crypto.getRandomValues(new Uint32Array(12));
  const raw = Array.from(bytes, (b) => chars[b % chars.length]).join('');
  return `${raw.slice(0, 4)}-${raw.slice(4, 8)}-${raw.slice(8)}`;
}

/** Add or change a staff user. passwordOnly: the ribbon's Password button (same form, password first). */
function UserDialog({ user, passwordOnly, onSaved, onClose }: { user: StaffUser | null; passwordOnly?: boolean; onSaved: () => Promise<unknown>; onClose: () => void }) {
  const { t, name } = useI18n();
  const a = useAdminText();
  const { user: me } = useAuth();
  const lookups = useLookups();
  const toast = useToast();
  const roles = useRoles();
  usePermissions();
  const [form, setForm] = useState({
    full_name: user?.full_name ?? '', login: user?.login ?? '', email: user?.email ?? '',
    role: String(user?.role.id ?? ''), status: user?.status ?? 1,
    branch_id: user?.branch_id ? String(user.branch_id) : '', job_title: user?.job_title ?? '', phone: user?.phone ?? '',
  });
  const [password, setPassword] = useState(passwordOnly || !user ? makePassword() : '');
  const [shown, setShown] = useState(true);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const set = (k: keyof typeof form) => (v: string) => setForm({ ...form, [k]: v });
  const self = !!user && user.id === me?.id;
  const myLevel = roles.data?.find((r) => r.id === me?.role.id)?.level ?? 0;
  const roleOptions = (roles.data ?? []).filter((r) => r.can_sign_in && r.level <= myLevel).map((r) => ({ value: String(r.id), label: name(r) }));
  const chosenRole = roles.data?.find((r) => String(r.id) === form.role);

  const save = async () => {
    setBusy(true);
    setErrors({});
    try {
      const payload = {
        ...form, role: Number(form.role), login: form.login || null, branch_id: form.branch_id ? Number(form.branch_id) : null,
        job_title: form.job_title || null, phone: form.phone || null, password: password || undefined,
      };
      if (user) await api.put<Single<StaffUser>>(`/users/${user.id}`, payload);
      else await api.post<Single<StaffUser>>('/users', payload);
      await onSaved();
      toast(password && user ? a('adPasswordSet') : t('saved'));
      onClose();
    } catch (err) {
      if (err instanceof ApiError && err.status === 422) {
        const found: Record<string, string> = {};
        for (const key of Object.keys(err.errors)) found[key] = fieldError(err.field(key) ?? '', t);
        setErrors(found);
      } else toast(err instanceof ApiError ? err.message : t('error'), 'bad');
    } finally {
      setBusy(false);
    }
  };

  const ready = form.full_name.trim() && form.email.trim() && form.role && (user || password.length >= 10);
  return (
    <Dialog title={user ? (passwordOnly ? a('adNewPassword') : a('adEditUser')) : a('adNewUser')} subtitle={user?.full_name} icon={passwordOnly ? 'key' : user ? 'edit' : 'userplus'} width={passwordOnly ? 520 : 760} closeOnOverlay={false} onClose={onClose}
      onKeyDown={(e) => { if (e.key === 'Enter' && e.ctrlKey && ready) void save(); }}
      footer={<>
        <span className="muted small row" style={{ gap: 6 }}><Icon name="info" size={14} />{a('adSignsOut')}</span>
        <span className="grow" />
        <Button onClick={onClose}>{t('cancel')}</Button>
        <Button variant="primary" icon="check" busy={busy} disabled={!ready} onClick={() => void save()}>{t('save')}</Button>
      </>}>
      <div className="col" style={{ gap: 12 }}>
      {!passwordOnly && (
        <FormSection title={a('adAccount')} icon="user" columns={2}>
          <TextField label={t('fullName')} required value={form.full_name} onValue={set('full_name')} error={errors.full_name} fieldClass="span-2" autoFocus />
          <TextField label={a('adEmail')} required ltr value={form.email} onValue={set('email')} error={errors.email} />
          <TextField label={a('adLogin')} ltr value={form.login} onValue={set('login')} error={errors.login} hint={a('adLoginHint')} />
        </FormSection>
      )}
      <FormSection title={user ? a('adNewPassword') : t('password')} icon="key" columns={2}>
        <Field label={t('password')} required={!user} error={errors.password} hint={user && !passwordOnly ? a('adPasswordKeep') : a('adPasswordRule')} className="span-2">
          {(id) => (
            <div className="row" style={{ gap: 6 }}>
              <input id={id} className={`input grow ${errors.password ? 'invalid' : ''}`} dir="ltr" spellCheck={false} type={shown ? 'text' : 'password'} value={password}
                autoComplete="new-password" onChange={(e) => setPassword(e.target.value)} style={{ fontFamily: 'Consolas, monospace' }} />
              <Button icon="eye" onClick={() => setShown(!shown)} aria-pressed={shown}>{a('adShow')}</Button>
              <Button icon="refresh" onClick={() => { setPassword(makePassword()); setShown(true); }}>{a('adGenerate')}</Button>
              <Button icon="copy" disabled={!password} onClick={() => { void copyText(password); toast(t('copied')); }}>{a('adCopy')}</Button>
            </div>
          )}
        </Field>
        {password && <div className="span-2 muted small row" style={{ gap: 6, marginTop: -4 }}><Icon name="alert" size={14} className="c-amber" />{a('adCopyPassword')}</div>}
      </FormSection>
      {!passwordOnly && (
        <>
          <FormSection title={a('adRoleAccess')} icon="shield" columns={2}>
            <SelectField label={a('adRole')} required value={form.role} onValue={set('role')} error={errors.role} options={roleOptions} placeholder="—" disabled={self} />
            <Field label={t('status')} error={errors.status}>
              {() => (
                <div className="seg" role="radiogroup" aria-label={t('status')}>
                  <button type="button" role="radio" aria-checked={form.status === 1} className={form.status === 1 ? 'on' : ''} disabled={self} onClick={() => setForm({ ...form, status: 1 })}><Icon name="check" size={15} />{a('adActive')}</button>
                  <button type="button" role="radio" aria-checked={form.status === 0} className={form.status === 0 ? 'on' : ''} disabled={self} onClick={() => setForm({ ...form, status: 0 })}><Icon name="pause" size={15} />{a('adSuspended')}</button>
                </div>
              )}
            </Field>
            {self && <div className="span-2 muted small">{a('adCantSelf')}</div>}
            {chosenRole && (
              <div className="span-2" style={{ padding: '8px 12px', border: '1px solid var(--line)', borderRadius: 8, fontSize: 12.5, background: 'var(--surface-2, #f8f9fb)' }}>
                <b>{a('adWhatRoleCan')}</b>
                <PermissionSummary role={chosenRole} inline />
              </div>
            )}
          </FormSection>
          <FormSection title={a('adStaffProfile')} icon="idcard" columns={3}>
            <TextField label={a('adJobTitle')} value={form.job_title} onValue={set('job_title')} error={errors.job_title} />
            <TextField label={t('phone')} ltr value={form.phone} onValue={set('phone')} error={errors.phone} />
            <SelectField label={t('branch')} value={form.branch_id} onValue={set('branch_id')} error={errors.branch_id} placeholder="—"
              options={lookups.list('branches').map((b) => ({ value: String(b.id), label: name(b) }))} />
          </FormSection>
        </>
      )}
      </div>
    </Dialog>
  );
}
