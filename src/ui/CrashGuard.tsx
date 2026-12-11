import type { ReactNode } from 'react';
import { useI18n } from '../lib/i18n';
import { ErrorBoundary } from './ErrorBoundary';

/** The whole window. */
export function AppCrashGuard({ children }: { children: ReactNode }) {
  const { t } = useI18n();
  return <ErrorBoundary title={t('crashTitle')} text={t('crashText')} reload={t('tryAgain')}>{children}</ErrorBoundary>;
}

/** One screen (a document tab): the other tabs keep working. */
export function ScreenCrashGuard({ children }: { children: ReactNode }) {
  const { t } = useI18n();
  return <ErrorBoundary compact title={t('crashTitle')} text={t('crashScreenText')} reload={t('tryAgain')}>{children}</ErrorBoundary>;
}
