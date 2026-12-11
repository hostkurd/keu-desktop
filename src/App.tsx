import { HashRouter, Navigate, type RouteObject } from 'react-router';
import { useAuth } from './lib/auth';
import { Shell } from './shell/Shell';
import { LoginPage } from './pages/LoginPage';
import { useWindowMode } from './lib/window';
import { DashboardPage } from './pages/DashboardPage';
import { EngineersPage } from './pages/engineers/EngineersPage';
import { EngineerFormPage } from './pages/engineers/EngineerFormPage';
import { ComingSoon } from './pages/ComingSoon';
import { Spinner } from './ui/controls';

/** Every screen. Each open tab is routed by its own path, so these are matched per tab. */
const routes: RouteObject[] = [
  { path: '/', element: <DashboardPage /> },
  { path: '/engineers', element: <EngineersPage /> },
  { path: '/engineers/new', element: <EngineerFormPage /> },
  { path: '/engineers/:id', element: <EngineerFormPage /> },
  { path: '/bureaus/*', element: <ComingSoon title="bureaus" icon="building" /> },
  { path: '/payments/*', element: <ComingSoon title="payments" icon="money" /> },
  { path: '/reports/*', element: <ComingSoon title="reports" icon="chart" /> },
  { path: '/admin/*', element: <ComingSoon title="admin" icon="shield" /> },
  { path: '*', element: <Navigate to="/" replace /> },
];

export function App() {
  const { user, checking } = useAuth();
  useWindowMode(user ? 'app' : 'login');
  if (checking) {
    return <div style={{ height: '100vh', display: 'flex', alignItems: 'center', justifyContent: 'center' }}><Spinner size={28} /></div>;
  }
  if (!user) return <LoginPage />;
  // A hash router: the installed app serves files, not routes.
  return (
    <HashRouter>
      <Shell routes={routes} />
    </HashRouter>
  );
}
