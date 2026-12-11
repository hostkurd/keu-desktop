import { DirectionProvider, MantineProvider, Center, Loader, createTheme } from '@mantine/core';
import { DatesProvider } from '@mantine/dates';
import { Notifications } from '@mantine/notifications';
import 'dayjs/locale/ku';
import { HashRouter, Navigate, Route, Routes } from 'react-router';
import { useI18n } from './lib/i18n';
import { useAuth } from './lib/auth';
import { Layout } from './components/Layout';
import { LoginPage } from './pages/LoginPage';
import { DashboardPage } from './pages/DashboardPage';
import { EngineersPage } from './pages/engineers/EngineersPage';
import { EngineerFormPage } from './pages/engineers/EngineerFormPage';
import { ComingSoon } from './pages/ComingSoon';

const theme = createTheme({
  primaryColor: 'teal',
  fontFamily: 'var(--keu-font)',
  headings: { fontFamily: 'var(--keu-font)' },
  defaultRadius: 'md',
});

export function App() {
  const { dir, lang } = useI18n();

  return (
    <DirectionProvider initialDirection={dir} key={dir}>
      <MantineProvider theme={theme}>
        {/* dayjs "ku" is Sorani; the week starts on Saturday, the weekend is Friday and Saturday. */}
        <DatesProvider settings={{ locale: lang === 'ku' ? 'ku' : 'en', firstDayOfWeek: 6, weekendDays: [5, 6] }}>
          <Notifications position="bottom-left" />
          <Screens />
        </DatesProvider>
      </MantineProvider>
    </DirectionProvider>
  );
}

function Screens() {
  const { user, checking } = useAuth();

  if (checking) {
    return (
      <Center h="100vh">
        <Loader />
      </Center>
    );
  }
  if (!user) return <LoginPage />;

  // A hash router: the Tauri app serves files, not routes.
  return (
    <HashRouter>
      <Routes>
        <Route element={<Layout />}>
          <Route index element={<DashboardPage />} />
          <Route path="engineers" element={<EngineersPage />} />
          <Route path="engineers/new" element={<EngineerFormPage />} />
          <Route path="engineers/:id" element={<EngineerFormPage />} />
          <Route path="bureaus/*" element={<ComingSoon title="bureaus" />} />
          <Route path="projects/*" element={<ComingSoon title="projects" />} />
          <Route path="payments/*" element={<ComingSoon title="payments" />} />
          <Route path="reports/*" element={<ComingSoon title="reports" />} />
          <Route path="users/*" element={<ComingSoon title="users" />} />
          <Route path="roles/*" element={<ComingSoon title="roles" />} />
          <Route path="lookups/*" element={<ComingSoon title="lookups" />} />
          <Route path="activity/*" element={<ComingSoon title="activity" />} />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Route>
      </Routes>
    </HashRouter>
  );
}
