import { AppShell, Burger, Button, Group, NavLink, ScrollArea, Text } from '@mantine/core';
import { useDisclosure } from '@mantine/hooks';
import {
  IconActivity, IconBuildingCommunity, IconCash, IconChartBar, IconHome, IconList, IconLogout,
  IconShieldLock, IconUsers, IconUserCog, IconBuildingSkyscraper,
} from '@tabler/icons-react';
import { NavLink as RouterLink, Outlet, useLocation } from 'react-router';
import { useAuth } from '../lib/auth';
import { useI18n, type Key } from '../lib/i18n';

type Item = { to: string; label: Key; icon: typeof IconHome; permission?: string };

const ITEMS: Item[] = [
  { to: '/', label: 'dashboard', icon: IconHome },
  { to: '/engineers', label: 'engineers', icon: IconUsers, permission: 'engineers.view' },
  { to: '/bureaus', label: 'bureaus', icon: IconBuildingCommunity, permission: 'bureaus.view' },
  { to: '/projects', label: 'projects', icon: IconBuildingSkyscraper, permission: 'supervision.view' },
  { to: '/payments', label: 'payments', icon: IconCash },
  { to: '/reports', label: 'reports', icon: IconChartBar, permission: 'reports.view' },
  { to: '/users', label: 'users', icon: IconUserCog, permission: 'users.manage' },
  { to: '/roles', label: 'roles', icon: IconShieldLock, permission: 'roles.manage' },
  { to: '/lookups', label: 'lookups', icon: IconList, permission: 'lookups.manage' },
  { to: '/activity', label: 'activity', icon: IconActivity, permission: 'activity.view' },
];

export function Layout() {
  const [opened, { toggle, close }] = useDisclosure();
  const { user, can, signOut } = useAuth();
  const { t, lang, setLang, name } = useI18n();
  const location = useLocation();

  const visible = ITEMS.filter((item) => {
    if (item.to === '/payments') return can('payments.engineers.view') || can('payments.bureaus.view');
    return !item.permission || can(item.permission);
  });

  return (
    <AppShell header={{ height: 56 }} navbar={{ width: 230, breakpoint: 'sm', collapsed: { mobile: !opened } }} padding="md">
      <AppShell.Header>
        <Group h="100%" px="md" justify="space-between" wrap="nowrap">
          <Group gap="sm" wrap="nowrap">
            <Burger opened={opened} onClick={toggle} hiddenFrom="sm" size="sm" />
            <Text fw={700} size="lg">{t('appName')}</Text>
          </Group>
          <Group gap="xs" wrap="nowrap">
            <Text size="sm" c="dimmed" visibleFrom="sm">
              {user?.name} · {user ? name({ name_ku: user.role.name_ku ?? '', name_en: user.role.name_en }) : ''}
            </Text>
            <Button variant="subtle" size="compact-sm" onClick={() => setLang(lang === 'ku' ? 'en' : 'ku')}>
              {t('language')}
            </Button>
            <Button variant="light" color="gray" size="compact-sm" leftSection={<IconLogout size={16} />} onClick={() => void signOut()}>
              {t('signOut')}
            </Button>
          </Group>
        </Group>
      </AppShell.Header>

      <AppShell.Navbar p="xs">
        <ScrollArea>
          {visible.map((item) => (
            <NavLink
              key={item.to}
              component={RouterLink}
              to={item.to}
              label={t(item.label)}
              leftSection={<item.icon size={18} />}
              active={item.to === '/' ? location.pathname === '/' : location.pathname.startsWith(item.to)}
              onClick={close}
            />
          ))}
        </ScrollArea>
      </AppShell.Navbar>

      <AppShell.Main>
        <Outlet />
      </AppShell.Main>
    </AppShell>
  );
}
