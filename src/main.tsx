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
import './styles.css';
import { I18nProvider } from './lib/i18n';
import { AuthProvider } from './lib/auth';
import { ToastProvider } from './ui/popups';
import { App } from './App';
import { SettingsProvider } from './lib/settings';
import { AppCrashGuard } from './ui/CrashGuard';
import { initDevice } from './lib/device';
import { watchKeyboard } from './ui/popout';

watchKeyboard(window);

const queryClient = new QueryClient({
  defaultOptions: {
    queries: { retry: 1, refetchOnWindowFocus: false, staleTime: 30_000 },
  },
});

// The app's own right-click menus replace the browser's, except in text boxes.
document.addEventListener('contextmenu', (e) => {
  const el = e.target as HTMLElement;
  if (!el.closest('input, textarea, [contenteditable="true"]')) e.preventDefault();
});

// This computer's activation is read first: every request sends it.
void initDevice().then(() => ReactDOM.createRoot(document.getElementById('root')!).render(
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
