import { useState } from 'react';
import { Alert, Anchor, Button, Center, Collapse, Paper, PasswordInput, Stack, Text, TextInput, Title } from '@mantine/core';
import { useForm } from '@mantine/form';
import { ApiError, DEFAULT_SERVER, inTauri, serverUrl, setServerUrl } from '../lib/api';
import { useAuth } from '../lib/auth';
import { useI18n } from '../lib/i18n';

export function LoginPage() {
  const { signIn } = useAuth();
  const { t, lang, setLang } = useI18n();
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [showServer, setShowServer] = useState(false);

  const form = useForm({
    initialValues: { email: '', password: '', server: inTauri ? serverUrl() : DEFAULT_SERVER },
    validate: {
      email: (v) => (v.trim() ? null : t('required')),
      password: (v) => (v ? null : t('required')),
    },
  });

  const submit = form.onSubmit(async (values) => {
    setError(null);
    setBusy(true);
    if (inTauri) setServerUrl(values.server);
    try {
      await signIn(values.email.trim(), values.password);
    } catch (e) {
      if (e instanceof ApiError && e.status === 401) setError(t('wrongLogin'));
      else if (e instanceof ApiError && e.status === 0) setError(t('networkError'));
      else setError(e instanceof Error ? e.message : t('error'));
    } finally {
      setBusy(false);
    }
  });

  return (
    <Center mih="100vh" bg="gray.0">
      <Paper withBorder shadow="sm" p="xl" w={380} radius="lg">
        <form onSubmit={submit}>
          <Stack>
            <div>
              <Title order={2} ta="center">{t('appName')}</Title>
              <Text c="dimmed" ta="center" size="sm">{t('appShort')}</Text>
            </div>
            {error && <Alert color="red">{error}</Alert>}
            <TextInput label={t('email')} autoComplete="username" autoFocus {...form.getInputProps('email')} />
            <PasswordInput label={t('password')} autoComplete="current-password" {...form.getInputProps('password')} />
            <Button type="submit" loading={busy} fullWidth>{t('signIn')}</Button>
            {inTauri && (
              <>
                <Anchor size="xs" c="dimmed" ta="center" onClick={() => setShowServer((v) => !v)}>{t('server')}</Anchor>
                <Collapse expanded={showServer}>
                  <TextInput dir="ltr" description={t('serverHint')} {...form.getInputProps('server')} />
                </Collapse>
              </>
            )}
            <Anchor size="sm" ta="center" onClick={() => setLang(lang === 'ku' ? 'en' : 'ku')}>{t('language')}</Anchor>
          </Stack>
        </form>
      </Paper>
    </Center>
  );
}
