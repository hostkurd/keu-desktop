import { useEffect, useState, type ReactNode } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { ApiError, api, type Single } from '../../lib/api';
import { useAuth } from '../../lib/auth';
import { fieldError } from '../../lib/errors';
import { useI18n } from '../../lib/i18n';
import { keys, useShortcut } from '../../shell/docs';
import { Ribbon, RibbonButton, RibbonGroup } from '../../shell/ribbon';
import { StatusText } from '../../shell/StatusText';
import { Button, Checkbox, Chip, Spinner, TextField } from '../../ui/controls';
import { DataTable, type Column } from '../../ui/DataTable';
import { Icon, type IconName } from '../../ui/Icon';
import { Pane, Toolbar } from '../../ui/layout';
import { Dialog, Menu, useMenu, useToast, MessageBox } from '../../ui/popups';
import { useAdminText, type AdKey } from './text';
import { grants, type Permission, type Role } from './types';

/** How the permission list is shown: each permission under its area (from the API; list permissions sit with the part of the app they belong to). */
const AREAS: { key: string; label: AdKey; icon: IconName }[] = [
  { key: 'engineers', label: 'pgEngineers', icon: 'users' },
  { key: 'registrations', label: 'pgRegistrations', icon: 'userplus' },
  { key: 'portal', label: 'pgPortal', icon: 'globe' },
  { key: 'bureaus', label: 'pgBureaus', icon: 'building' },
  { key: 'supervision', label: 'pgSupervision', icon: 'project' },
  { key: 'payments', label: 'pgPayments', icon: 'money' },
  { key: 'documents', label: 'pgDocuments', icon: 'folder' },
  { key: 'letters', label: 'pgLetters', icon: 'letter' },
  { key: 'reports', label: 'pgReports', icon: 'chart' },
  { key: 'admin', label: 'pgAdmin', icon: 'shield' },
];
const ADMIN_GROUPS = ['lookups', 'lists', 'users', 'roles', 'activity', 'license'];
const areaOf = (p: Permission) => p.area ?? (ADMIN_GROUPS.includes(p.group) ? 'admin' : p.group);
const inArea = (p: Permission, area: (typeof AREAS)[number]) => areaOf(p) === area.key;

export function useRoles() {
  return useQuery({ queryKey: ['admin-roles'], queryFn: () => api.get<Single<Role[]>>('/roles').then((r) => r.data), staleTime: 60_000 });
}

export function usePermissions() {
  return useQuery({ queryKey: ['admin-permissions'], queryFn: () => api.get<Single<Permission[]>>('/permissions').then((r) => r.data), staleTime: Infinity });
}

/** "Engineers: all · Payments: 2 of 5 …" for a role. */
export function PermissionSummary({ role, inline }: { role: Role; inline?: boolean }) {
  const { number, t } = useI18n();
  const a = useAdminText();
  const all = usePermissions().data ?? [];
  if (role.permissions.includes('*')) return <div style={{ marginTop: 6 }}><Chip tone="head">{a('adEverything')}</Chip></div>;
  const parts = AREAS.map((area) => {
    const names = all.filter((p) => inArea(p, area));
    const have = names.filter((p) => grants(role.permissions, p.name)).length;
    return { area, have, of: names.length };
  }).filter((p) => p.have > 0);
  if (parts.length === 0) return <div className="muted" style={{ marginTop: 6 }}>—</div>;
  return (
    <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, marginTop: 6, flexDirection: inline ? 'row' : 'column' }}>
      {parts.map(({ area, have, of }) => (
        <span key={area.label} className="row" style={{ gap: 6 }}>
          <Icon name={area.icon} size={14} className="c-blue" />
          <span>{a(area.label)}</span>
          <span className="muted">{have === of ? `(${t('all')})` : `(${number(have)}/${number(of)})`}</span>
        </span>
      ))}
    </div>
  );
}

export function RolesView({ nav }: { nav: ReactNode }) {
  const { t, number, name } = useI18n();
  const a = useAdminText();
  const { user: me } = useAuth();
  const toast = useToast();
  const menu = useMenu();
  const queryClient = useQueryClient();
  const roles = useRoles();
  usePermissions();
  const [selected, setSelected] = useState<number | null>(null);
  const [editing, setEditing] = useState<{ role: Role | null; copyOf?: Role } | null>(null);
  const [deleting, setDeleting] = useState<Role | null>(null);

  const rows = roles.data ?? [];
  const chosen = rows.find((r) => r.id === selected) ?? null;
  useEffect(() => {
    if (rows.length > 0 && !rows.some((r) => r.id === selected)) setSelected(rows[0].id);
  }, [rows, selected]);
  const myLevel = rows.find((r) => r.id === me?.role.id)?.level ?? 0;
  const canChange = (r: Role) => !r.locked && r.level <= myLevel;

  const refresh = () => Promise.all([
    queryClient.invalidateQueries({ queryKey: ['admin-roles'] }),
    queryClient.invalidateQueries({ queryKey: ['admin-users'] }),
  ]);
  const remove = async () => {
    if (!deleting) return;
    try {
      await api.delete(`/roles/${deleting.id}`);
      toast(t('deleted'));
      setDeleting(null);
      await refresh();
    } catch (e) {
      toast(e instanceof ApiError ? e.message : t('error'), 'bad');
    }
  };

  const columns: Column<Role>[] = [
    { key: 'name', label: a('adRole'), width: '34%', render: (r) => (
      <span className="row" style={{ gap: 8 }}>
        <Icon name={r.locked ? 'lock' : 'shield'} size={15} className={r.locked ? 'c-amber' : 'c-blue'} />
        <span>{name(r)}</span>
        {r.locked && <Chip tone="head">{a('adLocked')}</Chip>}
      </span>
    ) },
    { key: 'level', label: a('adLevel'), width: '10%', ltr: true, render: (r) => number(r.level) },
    { key: 'users', label: a('adUsers'), width: '12%', ltr: true, render: (r) => number(r.users) },
    { key: 'perm', label: a('adPermissions'), width: '24%', render: (r) => (r.permissions.includes('*') ? a('adEverything') : `${number(r.permissions.length)} ${a('adPermissionsOf')}`) },
    { key: 'signin', label: a('adCanSignIn'), width: '20%', render: (r) => (r.can_sign_in ? <Chip tone="ok">{a('adCanSignIn')}</Chip> : <Chip tone="mute">{a('adNoSignIn')}</Chip>) },
  ];

  const rowMenu = (r: Role, x: number, y: number) => menu.open({
    x, y, head: name(r),
    items: [
      { label: canChange(r) ? t('openEdit') : t('open'), icon: 'edit', shortcut: 'Enter', onSelect: () => setEditing({ role: r }) },
      { label: a('adDuplicate'), icon: 'copy', onSelect: () => setEditing({ role: null, copyOf: r }) },
      { separator: true },
      { label: t('delete'), icon: 'trash', danger: true, disabled: !canChange(r) || r.users > 0, onSelect: () => setDeleting(r) },
    ],
  });

  useShortcut(keys.ctrl('n'), () => setEditing({ role: null }));
  useShortcut(keys.plain('F5'), () => void roles.refetch());

  return (
    <>
      <Ribbon>
        <RibbonGroup label={a('adRole')}>
          <RibbonButton icon="shield" label={t('rbAdd')} onClick={() => setEditing({ role: null })} shortcut="Ctrl+N" />
          <RibbonButton icon="edit" label={t('rbEdit')} onClick={() => chosen && setEditing({ role: chosen })} disabled={!chosen} shortcut="Enter" />
          <RibbonButton icon="copy" label={a('adDuplicate')} onClick={() => chosen && setEditing({ role: null, copyOf: chosen })} disabled={!chosen} />
          <RibbonButton icon="trash" tone="red" label={t('rbDelete')} onClick={() => chosen && setDeleting(chosen)} disabled={!chosen || !canChange(chosen) || chosen.users > 0} />
        </RibbonGroup>
        <RibbonGroup label={t('data')}>
          <RibbonButton icon="refresh" label={t('rbRefresh')} onClick={() => void roles.refetch()} shortcut="F5" />
        </RibbonGroup>
      </Ribbon>
      <StatusText>{number(rows.length)} {a('adRoles')}</StatusText>

      <Pane width={236}>{nav}</Pane>

      <div className="col grow">
        <Toolbar>
          <span className="muted small row" style={{ gap: 6 }}><Icon name="info" size={14} />{a('adLevelHint')}</span>
          <span className="grow" />
          {roles.isFetching && <Spinner size={16} />}
        </Toolbar>
        <DataTable label={a('adRoles')} columns={columns} rows={rows} rowKey={(r) => r.id} selected={selected}
          onSelect={(r) => setSelected(r.id)} onOpen={(r) => setEditing({ role: r })} onContextMenu={rowMenu}
          loading={roles.isLoading} empty={t('noResults')} />
      </div>

      <Pane width={340} side="end">
        {chosen ? <RolePreview role={chosen} onEdit={() => setEditing({ role: chosen })} /> : <div className="empty">{t('selectARow')}</div>}
      </Pane>

      <Menu state={menu.state} onClose={menu.close} />
      {editing && <RoleDialog role={editing.role} copyOf={editing.copyOf} readOnly={!!editing.role && !canChange(editing.role)} maxLevel={myLevel} onSaved={refresh} onClose={() => setEditing(null)} />}
      {deleting && (
        <MessageBox kind="warning" title={a('adDeleteRole')} onClose={() => setDeleting(null)}
          buttons={[{ label: t('delete'), onClick: () => void remove(), primary: true }, { label: t('cancel'), onClick: () => setDeleting(null), focus: true }]}>
          <p>{t('confirmDelete')}</p>
          <p><b>{name(deleting)}</b></p>
        </MessageBox>
      )}
    </>
  );
}

/** The chosen role's permissions, read-only, in the side pane. */
function RolePreview({ role, onEdit }: { role: Role; onEdit: () => void }) {
  const { t, name, number, lang } = useI18n();
  const a = useAdminText();
  const all = usePermissions().data ?? [];
  const label = (p: Permission) => (lang === 'ku' ? p.label_ku : p.label_en);
  return (
    <>
      <div className="col" style={{ padding: '18px 18px 12px', gap: 6, borderBottom: '1px solid var(--line-2)' }}>
        <div className="row" style={{ gap: 8 }}>
          <Icon name={role.locked ? 'lock' : 'shield'} size={22} className={role.locked ? 'c-amber' : 'c-blue'} />
          <b style={{ fontSize: 15 }} className="grow">{name(role)}</b>
          <Button size="sm" icon="edit" onClick={onEdit}>{role.locked ? t('open') : t('rbEdit')}</Button>
        </div>
        {role.description && <span className="muted small">{role.description}</span>}
        <div className="row small" style={{ gap: 6, flexWrap: 'wrap' }}>
          <Chip tone="info">{a('adLevel')} {number(role.level)}</Chip>
          <Chip tone="mute">{number(role.users)} {a('adUsersWord')}</Chip>
          {role.can_sign_in ? <Chip tone="ok">{a('adCanSignIn')}</Chip> : <Chip tone="mute">{a('adNoSignIn')}</Chip>}
        </div>
      </div>
      <div style={{ padding: '8px 14px 18px', overflow: 'auto' }}>
        {role.permissions.includes('*') && <p className="muted small" style={{ margin: '6px 4px' }}>{a('adLockedHint')}</p>}
        {AREAS.map((area) => {
          const items = all.filter((p) => inArea(p, area));
          const have = items.filter((p) => grants(role.permissions, p.name));
          return (
            <div key={area.label} style={{ padding: '8px 4px', borderBottom: '1px solid var(--line-2)' }}>
              <div className="row" style={{ gap: 6, fontWeight: 600, fontSize: 12.5 }}>
                <Icon name={area.icon} size={15} className={have.length ? 'c-blue' : 'c-gray'} />
                <span className="grow">{a(area.label)}</span>
                <span className="muted small">{number(have.length)}/{number(items.length)}</span>
              </div>
              <div className="col" style={{ gap: 3, marginTop: 5, paddingInlineStart: 21 }}>
                {items.map((p) => {
                  const on = grants(role.permissions, p.name);
                  return (
                    <span key={p.name} className={`row small ${on ? '' : 'muted'}`} style={{ gap: 6 }}>
                      <Icon name={on ? 'check' : 'x'} size={13} className={on ? 'c-green' : 'c-gray'} />
                      {label(p)}
                    </span>
                  );
                })}
              </div>
            </div>
          );
        })}
      </div>
    </>
  );
}

/** Add, change or duplicate a role: names, level, sign-in and the permission matrix. */
function RoleDialog({ role, copyOf, readOnly, maxLevel, onSaved, onClose }: {
  role: Role | null; copyOf?: Role; readOnly: boolean; maxLevel: number; onSaved: () => Promise<unknown>; onClose: () => void;
}) {
  const { t, lang, number } = useI18n();
  const a = useAdminText();
  const toast = useToast();
  const all = usePermissions().data ?? [];
  const from = role ?? copyOf;
  const [ku, setKu] = useState(role ? role.name_ku : copyOf ? `${a('adCopyOf')} ${copyOf.name_ku}` : '');
  const [en, setEn] = useState(role ? (role.name_en ?? '') : copyOf?.name_en ? `Copy of ${copyOf.name_en}` : '');
  const [description, setDescription] = useState(from?.description ?? '');
  const [level, setLevel] = useState(String(from ? Math.min(from.level, maxLevel, 99) : 10));
  const [signIn, setSignIn] = useState(from?.can_sign_in ?? true);
  const [perms, setPerms] = useState<string[]>(from?.permissions.filter((p) => p !== '*') ?? []);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const everything = !!role?.permissions.includes('*');
  const disabled = readOnly || everything;
  const label = (p: Permission) => (lang === 'ku' ? p.label_ku : p.label_en);

  /** Unticking one permission of a whole group ("payments.*") keeps the rest of the group by name. */
  const toggleOne = (p: Permission, on: boolean) => setPerms((now) => {
    if (on) return compress([...now, p.name]);
    if (now.includes(`${p.group}.*`)) {
      const others = all.filter((x) => x.group === p.group && x.name !== p.name).map((x) => x.name);
      return [...now.filter((x) => x !== `${p.group}.*`), ...others];
    }
    return now.filter((x) => x !== p.name);
  });
  /** A group held in full is saved as "group.*", so new permissions of that group come with it. */
  const compress = (list: string[]) => {
    let out = Array.from(new Set(list));
    for (const g of new Set(all.map((p) => p.group))) {
      const names = all.filter((p) => p.group === g).map((p) => p.name);
      if (names.length > 1 && names.every((n) => out.includes(n) || out.includes(`${g}.*`))) out = [...out.filter((x) => !names.includes(x) && x !== `${g}.*`), `${g}.*`];
    }
    return out;
  };
  /** Ticks or unticks every permission of an area. A group that is only partly in the area ("lists.*") is split into names first. */
  const toggleArea = (area: (typeof AREAS)[number], on: boolean) => setPerms((now) => {
    const names = all.filter((p) => inArea(p, area)).map((p) => p.name);
    const expanded = now.flatMap((x) => (x.endsWith('.*') ? all.filter((p) => p.group === x.slice(0, -2)).map((p) => p.name) : [x]));
    const rest = expanded.filter((x) => !names.includes(x));
    return compress(on ? [...rest, ...names] : rest);
  });

  const save = async () => {
    setBusy(true);
    setErrors({});
    try {
      const payload = { name_ku: ku, name_en: en || null, description: description || null, level: Number(level) || 0, can_sign_in: signIn, permissions: perms };
      if (role) await api.put(`/roles/${role.id}`, payload);
      else await api.post('/roles', payload);
      await onSaved();
      toast(t('saved'));
      onClose();
    } catch (err) {
      if (err instanceof ApiError && err.status === 422) {
        const found: Record<string, string> = {};
        for (const key of Object.keys(err.errors)) found[key.startsWith('permissions') ? 'permissions' : key] = fieldError(err.field(key) ?? '', t);
        setErrors(found);
      } else toast(err instanceof ApiError ? err.message : t('error'), 'bad');
    } finally {
      setBusy(false);
    }
  };

  const count = everything ? all.length : all.filter((p) => grants(perms, p.name)).length;
  return (
    <Dialog title={role ? a('adEditRole') : a('adNewRole')} subtitle={role ? (lang === 'ku' ? role.name_ku : role.name_en ?? role.name_ku) : undefined}
      icon="shield" width={900} height={660} closeOnOverlay={false} onClose={onClose}
      onKeyDown={(e) => { if (e.key === 'Enter' && e.ctrlKey && ku.trim() && !disabled) void save(); }}
      footer={<>
        {everything ? <span className="muted small row" style={{ gap: 6 }}><Icon name="lock" size={14} className="c-amber" />{a('adLockedHint')}</span>
          : <span className="muted small">{number(count)}/{number(all.length)} {a('adPermissionsOf')} {a('adChosen')}</span>}
        <span className="grow" />
        <Button onClick={onClose}>{disabled ? t('close') : t('cancel')}</Button>
        {!disabled && <Button variant="primary" icon="check" busy={busy} disabled={!ku.trim()} onClick={() => void save()}>{t('save')}</Button>}
      </>}>
      <div className="form-grid" style={{ padding: 0, gridTemplateColumns: '1fr 1fr 120px 170px', alignItems: 'end' }}>
        <TextField label={t('nameKu')} required value={ku} onValue={setKu} error={errors.name_ku} disabled={disabled} autoFocus />
        <TextField label={t('nameEn')} ltr value={en} onValue={setEn} error={errors.name_en} disabled={disabled} />
        <TextField label={a('adLevel')} ltr value={level} onValue={(v) => setLevel(v.replace(/\D/g, '').slice(0, 2))} error={errors.level} disabled={disabled} />
        <div style={{ paddingBottom: 8 }}><Checkbox label={a('adCanSignIn')} checked={signIn} onValue={setSignIn} disabled={disabled} /></div>
        <TextField label={a('adDescription')} value={description} onValue={setDescription} error={errors.description} disabled={disabled} fieldClass="span-3" style={{ gridColumn: '1 / -1' }} />
      </div>
      <div className="row" style={{ margin: '16px 0 8px', gap: 8 }}>
        <b className="grow">{a('adPermissions')}</b>
        {errors.permissions && <span className="err small">{errors.permissions}</span>}
        {!disabled && <>
          <Button size="sm" onClick={() => setPerms(Array.from(new Set(all.map((p) => (all.filter((x) => x.group === p.group).length > 1 ? `${p.group}.*` : p.name)))))}>{a('adSelectAll')}</Button>
          <Button size="sm" onClick={() => setPerms([])}>{a('adSelectNone')}</Button>
        </>}
      </div>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(250px, 1fr))', gap: 10 }}>
        {AREAS.map((area) => {
          const items = all.filter((p) => inArea(p, area));
          const on = items.filter((p) => everything || grants(perms, p.name)).length;
          return (
            <section key={area.label} className="card" style={{ padding: '8px 12px 10px' }}>
              <label className="row" style={{ gap: 8, fontWeight: 600, paddingBottom: 6, borderBottom: '1px solid var(--line-2)', marginBottom: 6, cursor: disabled ? 'default' : 'pointer' }}>
                <input type="checkbox" checked={on === items.length && items.length > 0} disabled={disabled}
                  ref={(el) => { if (el) el.indeterminate = on > 0 && on < items.length; }}
                  onChange={(e) => toggleArea(area, e.target.checked)} />
                <Icon name={area.icon} size={16} className="c-blue" />
                <span className="grow">{a(area.label)}</span>
                <span className="muted small">{number(on)}/{number(items.length)}</span>
              </label>
              <div className="col" style={{ gap: 4 }}>
                {items.map((p) => {
                  return (
                    <Checkbox key={p.name} label={label(p)} checked={everything || grants(perms, p.name)} disabled={disabled} onValue={(v) => toggleOne(p, v)} />
                  );
                })}
              </div>
            </section>
          );
        })}
      </div>
    </Dialog>
  );
}
