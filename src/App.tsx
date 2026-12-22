import { LettersPage } from './pages/letters/LettersPage';
import { TemplatesTab } from './pages/letters/TemplatesTab';
import { ReportsPage } from './pages/reports/ReportsPage';
import { HashRouter, Navigate, type RouteObject } from 'react-router';
import { useAuth } from './lib/auth';
import { Shell } from './shell/Shell';
import { LoginPage } from './pages/LoginPage';
import { useWindowMode } from './lib/window';
import { DashboardPage } from './pages/DashboardPage';
import { EngineersPage } from './pages/engineers/EngineersPage';
import { EngineerProfilePage } from './pages/engineers/EngineerProfile';
import { RenewalCallsPage } from './pages/renewals/RenewalCallsPage';
import { PortalRequestsPage } from './pages/portal/PortalRequestsPage';
import { PortalAccountsPage } from './pages/portal/PortalAccountsPage';
import { PortalSummaryPage } from './pages/portal/PortalSummaryPage';
import { PortalMessagesPage } from './pages/portal/PortalMessagesPage';
import { RegistrationsPage } from './pages/registrations/RegistrationsPage';
import { BureausPage } from './pages/bureaus/BureausPage';
import { ProjectsPage } from './pages/projects/ProjectsPage';
import { AdminPage } from './pages/admin/AdminPage';
import { PaymentsPage } from './pages/payments/PaymentsPage';
import { Spinner } from './ui/controls';

/** Every screen. Each open tab is routed by its own path, so these are matched per tab. */
const routes: RouteObject[] = [
  { path: '/', element: <DashboardPage /> },
  { path: '/engineers', element: <EngineersPage /> },
  // The Portal tab (requests from portal users, their accounts, a summary). The old address still works.
  { path: '/engineers/requests', element: <Navigate to="/portal" replace /> },
  { path: '/portal', element: <PortalRequestsPage /> },
  { path: '/portal/accounts', element: <PortalAccountsPage /> },
  { path: '/portal/summary', element: <PortalSummaryPage /> },
  { path: '/portal/messages', element: <PortalMessagesPage /> },
  { path: '/engineers/:id', element: <EngineerProfilePage /> },
  { path: '/registrations', element: <RegistrationsPage /> },
  { path: '/bureaus', element: <BureausPage /> },
  { path: '/bureaus/calls', element: <RenewalCallsPage /> },
  { path: '/projects', element: <ProjectsPage /> },
  { path: '/payments', element: <PaymentsPage /> },
  { path: '/letters', element: <LettersPage /> },
  { path: '/letters/templates', element: <TemplatesTab /> },
  { path: '/reports/*', element: <ReportsPage /> },
  { path: '/admin/*', element: <AdminPage /> },
  { path: '*', element: <Navigate to="/" replace /> },
];

export function App() {
  const { user, checking } = useAuth();
  useWindowMode(checking ? null : user ? 'app' : 'login');
  if (checking) {
    return <div style={{ height: 'calc(100vh / var(--zoom, 1))', display: 'flex', alignItems: 'center', justifyContent: 'center' }}><Spinner size={28} /></div>;
  }
  if (!user) return <LoginPage />;
  // A hash router: the installed app serves files, not routes.
  return (
    <HashRouter>
      <Shell routes={routes} />
    </HashRouter>
  );
}
