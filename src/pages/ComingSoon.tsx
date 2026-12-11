import { Alert, Title, Stack } from '@mantine/core';
import { useI18n, type Key } from '../lib/i18n';

export function ComingSoon({ title }: { title: Key }) {
  const { t } = useI18n();
  return (
    <Stack>
      <Title order={2}>{t(title)}</Title>
      <Alert color="gray">{t('comingSoon')}</Alert>
    </Stack>
  );
}
