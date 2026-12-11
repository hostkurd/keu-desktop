import { Card, Group, SimpleGrid, Stack, Text, Title } from '@mantine/core';
import { useQuery } from '@tanstack/react-query';
import { api, type Single } from '../lib/api';
import { useAuth } from '../lib/auth';
import { useI18n } from '../lib/i18n';
import { useLookups } from '../lib/lookups';
import type { Summary } from '../lib/types';

export function DashboardPage() {
  const { user, can } = useAuth();
  const { t, number } = useI18n();
  const lookups = useLookups();
  const summary = useQuery({
    queryKey: ['reports', 'summary'],
    queryFn: () => api.get<Single<Summary>>('/reports/summary').then((r) => r.data),
    enabled: can('reports.view'),
  });
  const s = summary.data;

  return (
    <Stack>
      <Title order={2}>{user?.name}</Title>
      {s && (
        <>
          <SimpleGrid cols={{ base: 1, xs: 2, md: 4 }}>
            <Stat label={t('engineers')} value={number(s.engineers.total)} hint={`${t('living')}: ${number(s.engineers.living)}`} />
            <Stat label={t('bureaus')} value={number(s.bureaus.total)} hint={`${t('ownerNotLinked')}: ${number(s.bureaus.owner_not_linked)}`} />
            <Stat label={t('projects')} value={number(s.projects)} />
            <Stat label={t('blacklisted')} value={number(s.engineers.blacklisted)} />
          </SimpleGrid>
          <Card withBorder>
            <Text fw={600} mb="xs">{t('thisYearPayments')} ({s.payments_this_year.year})</Text>
            {s.payments_this_year.currencies.length === 0 && <Text c="dimmed">{t('noResults')}</Text>}
            {s.payments_this_year.currencies.map((c) => (
              <Group key={c.currency} gap="xl">
                <Text>{t('engineers')}: <span className="ltr">{number(c.engineers.total)} {c.currency}</span></Text>
                <Text>{t('bureaus')}: <span className="ltr">{number(c.bureaus.total)} {c.currency}</span></Text>
              </Group>
            ))}
          </Card>
          <Card withBorder>
            <Text fw={600} mb="xs">{t('bureaus')} · {t('status')}</Text>
            <Group gap="xl">
              {s.bureaus.by_status.map((row) => (
                <Text key={String(row.status_id)}>{lookups.label('bureau-statuses', row.status_id) || '—'}: {number(row.count)}</Text>
              ))}
            </Group>
          </Card>
        </>
      )}
    </Stack>
  );
}

function Stat({ label, value, hint }: { label: string; value: string; hint?: string }) {
  return (
    <Card withBorder>
      <Text c="dimmed" size="sm">{label}</Text>
      <Text fw={700} size="xl">{value}</Text>
      {hint && <Text c="dimmed" size="xs">{hint}</Text>}
    </Card>
  );
}
