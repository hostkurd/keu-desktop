import { useEffect, useState, type ReactNode } from 'react';
import { useLocation } from 'react-router';
import { useAuth } from '../../lib/auth';
import { useI18n } from '../../lib/i18n';
import { useLicense } from '../../lib/license';
import { ALL_LIST_PERMISSIONS } from '../../lib/listPermissions';
import { useDocument } from '../../shell/docs';
import type { IconName } from '../../ui/Icon';
import { NavItem, PaneTitle } from '../../ui/layout';
import { ActivityView } from './ActivityView';
import { ComputersView } from './ComputersView';
import { LicenseView } from './LicenseView';
import { ListsView } from './ListsView';
import { RolesView } from './RolesView';
import { UsersView } from './UsersView';
import { useAdminText, type AdKey } from './text';

export type AdminSection = 'users' | 'roles' | 'lists' | 'activity' | 'license' | 'computers';

const SECTIONS: { key: AdminSection; label: AdKey; icon: IconName; permission: string }[] = [
  { key: 'users', label: 'adUsers', icon: 'users', permission: 'users.manage' },
  { key: 'roles', label: 'adRoles', icon: 'shield', permission: 'roles.manage' },
  { key: 'lists', label: 'adLists', icon: 'list', permission: 'lists.*' },
  { key: 'activity', label: 'adActivity', icon: 'clock', permission: 'activity.view' },
  { key: 'license', label: 'adLicense', icon: 'key', permission: 'license.view' },
  { key: 'computers', label: 'adComputers', icon: 'monitor', permission: 'license.view' },
];

/** What the Activity log should open on, when another section sends the user there. */
export type ActivityFocus = { userId?: number; userName?: string; subjectType?: string; subjectId?: number } | null;

/**
 * The Admin tab: staff users, roles and permissions, the lookup lists and the
 * activity log. Each part shows only with its permission. Every part draws
 * its own ribbon and puts the section list at the top of its left pane.
 */
export function AdminPage() {
  const { t } = useI18n();
  const a = useAdminText();
  const { can } = useAuth();
  const license = useLicense();
  // Servers without licensing set up (development) have no License section.
  const allowed = SECTIONS.filter((s) => (s.permission === 'lists.*' ? ALL_LIST_PERMISSIONS.some(can) : can(s.permission)) && ((s.key !== 'license' && s.key !== 'computers') || license.data?.enabled !== false));
  // /admin/computers (from the "waiting for approval" bar) opens that section.
  const fromPath = useLocation().pathname.split('/')[2] as AdminSection | undefined;
  const [section, setSection] = useState<AdminSection>(allowed.find((s) => s.key === fromPath)?.key ?? allowed[0]?.key ?? 'users');
  useEffect(() => {
    if (fromPath && SECTIONS.some((s) => s.key === fromPath)) setSection(fromPath);
  }, [fromPath]);
  const [focus, setFocus] = useState<ActivityFocus>(null);
  useDocument(t('admin'), 'shield');

  const nav: ReactNode = (
    <>
      <PaneTitle>{a('adSections')}</PaneTitle>
      <div style={{ padding: '0 6px' }} className="col">
        {allowed.map((s) => (
          <NavItem key={s.key} icon={s.icon} label={a(s.label)} active={section === s.key} onClick={() => { setFocus(null); setSection(s.key); }} />
        ))}
      </div>
    </>
  );
  const showActivity = (f: ActivityFocus) => { setFocus(f); setSection('activity'); };

  if (allowed.length === 0) return null;
  return (
    <>
      {section === 'users' && <UsersView nav={nav} onActivity={showActivity} />}
      {section === 'roles' && <RolesView nav={nav} />}
      {section === 'lists' && <ListsView nav={nav} />}
      {section === 'license' && <LicenseView nav={nav} />}
      {section === 'computers' && <ComputersView nav={nav} />}
      {section === 'activity' && <ActivityView nav={nav} focus={focus} onFocus={setFocus} />}
    </>
  );
}
