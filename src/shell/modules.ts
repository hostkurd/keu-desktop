import type { Key } from '../lib/i18n';
import type { IconName } from '../ui/Icon';

/** The ribbon tabs: one per part of the app. */
export type Module = { key: string; label: Key; icon: IconName; path: string; permissions: string[] };

export const MODULES: Module[] = [
  { key: 'home', label: 'home', icon: 'home', path: '/', permissions: [] },
  { key: 'engineers', label: 'engineers', icon: 'users', path: '/engineers', permissions: ['engineers.view'] },
  { key: 'bureaus', label: 'bureaus', icon: 'building', path: '/bureaus', permissions: ['bureaus.view'] },
  { key: 'payments', label: 'payments', icon: 'money', path: '/payments', permissions: ['payments.engineers.view', 'payments.bureaus.view'] },
  { key: 'reports', label: 'reports', icon: 'chart', path: '/reports', permissions: ['reports.view'] },
  { key: 'admin', label: 'admin', icon: 'shield', path: '/admin', permissions: ['users.manage', 'roles.manage', 'lookups.manage', 'activity.view'] },
];

/** Settings is opened from the File and user menus; it has no ribbon tab of its own. */
export const SETTINGS: Module = { key: 'settings', label: 'settings', icon: 'gear', path: '/settings', permissions: [] };

export function moduleOf(path: string): Module {
  const first = '/' + (path.split('/')[1] ?? '');
  if (first === SETTINGS.path) return SETTINGS;
  return MODULES.find((m) => m.path !== '/' && m.path === first) ?? MODULES[0];
}
