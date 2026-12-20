import React from 'react';
import ReactDOM from 'react-dom/client';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import '@fontsource/vazirmatn/arabic-400.css';
import '@fontsource/vazirmatn/arabic-500.css';
import '@fontsource/vazirmatn/arabic-600.css';
import '@fontsource/vazirmatn/arabic-700.css';
import '@fontsource/vazirmatn/latin-400.css';
import '@fontsource/vazirmatn/latin-600.css';
import '@fontsource/vazirmatn/latin-700.css';
import './assets/fonts/fonts.css';
import './styles.css';
import { I18nProvider } from './lib/i18n';
import { AuthProvider } from './lib/auth';
import { ToastProvider } from './ui/popups';
import { App } from './App';
import { SettingsProvider } from './lib/settings';
import { AppCrashGuard } from './ui/CrashGuard';
import { initDevice } from './lib/device';
import { watchKeyboard } from './ui/popout';
import { isConnectionError, onReconnect, setConnectionProbe } from './lib/connection';
import { request, setServerUrl, inTauri } from './lib/api';
import { invoke } from '@tauri-apps/api/core';

watchKeyboard(window);

const queryClient = new QueryClient({
  defaultOptions: {
    // No second try when the server can't be reached: the connection bar
    // takes over and everything reloads once the server answers again.
    queries: { retry: (count, error) => !isConnectionError(error) && count < 1, refetchOnWindowFocus: false, staleTime: 30_000 },
  },
});

// While the server is down the app asks it again with a small public request.
setConnectionProbe(() => request('GET', '/license', { quiet401: true }));
// Once it answers, every screen and open form loads its data again.
onReconnect(() => void queryClient.invalidateQueries());

// The app's own right-click menus replace the browser's, except in text boxes.
document.addEventListener('contextmenu', (e) => {
  const el = e.target as HTMLElement;
  if (!el.closest('input, textarea, [contenteditable="true"]')) e.preventDefault();
});

// A server address given to the setup (KEU-Setup.exe /S /SERVER=https://...) is used once,
// before the first request; staff can change it later in the app.
const setupServer = inTauri
  ? invoke<string | null>('setup_server').then((url) => { if (url) setServerUrl(url); }).catch(() => {})
  : Promise.resolve();

// This computer's activation is read first: every request sends it.
void setupServer.then(initDevice).then(() => ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <I18nProvider>
      <QueryClientProvider client={queryClient}>
        <ToastProvider>
          <SettingsProvider>
            <AuthProvider>
              <AppCrashGuard>
                <App />
              </AppCrashGuard>
            </AuthProvider>
          </SettingsProvider>
        </ToastProvider>
      </QueryClientProvider>
    </I18nProvider>
  </React.StrictMode>,
));
