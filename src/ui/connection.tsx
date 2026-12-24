import { useEffect, useState, type ReactNode } from 'react';
import { checkNow, isConnectionError, useConnection } from '../lib/connection';
import { useI18n } from '../lib/i18n';
import { Icon } from './Icon';
import { Button } from './controls';
import { MessageBox } from './popups';

/** "3:12 PM" in English, "15:12" in Kurdish. */
export function useClock() {
  const { lang } = useI18n();
  return (ms: number | null) => {
    if (!ms) return '—';
    const d = new Date(ms);
    return lang === 'en'
      ? d.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' })
      : `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
  };
}

/** Seconds until the next automatic try, ticking. */
function useCountdown(at: number | null) {
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    if (!at) return;
    const id = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, [at]);
  return at ? Math.max(0, Math.ceil((at - now) / 1000)) : null;
}

/**
 * The red bar under the ribbon while the server can't be reached. It stays
 * until the connection is back (a toast would vanish and be forgotten).
 */
export function ConnectionBar() {
  const c = useConnection();
  const { t, number } = useI18n();
  const clock = useClock();
  const left = useCountdown(c.nextTry);
  if (c.status === 'ok') return null;
  return (
    <div role="alert" className="connbar">
      <Icon name="cloudoff" size={18} />
      <div className="grow col" style={{ gap: 1 }}>
        <b>{c.status === 'no-internet' ? t('connNoInternet') : t('connNoServer')}</b>
        <span>
          {c.lastOk && <>{t('connCached').replace('{time}', clock(c.lastOk))} </>}
          {t('connReadOnly')}
        </span>
      </div>
      <span className="connbar-try">
        {c.checking ? <><span className="spinner" style={{ width: 13, height: 13 }} />{t('connChecking')}</> : left !== null ? t('connRetryIn').replace('{n}', number(left)) : null}
      </span>
      <Button size="sm" icon="refresh" disabled={c.checking} onClick={() => void checkNow()}>{t('tryAgain')}</Button>
    </div>
  );
}

/**
 * Shown over a record form whose record could not be loaded: the fields stay
 * on screen, locked, and the record opens by itself when the server answers.
 */
export function LoadFailed({ error, onRetry, onClose }: { error: unknown; onRetry: () => void; onClose?: () => void }) {
  const { t } = useI18n();
  const c = useConnection();
  const conn = isConnectionError(error);
  return (
    <div className="load-failed" role="alert">
      <Icon name={conn ? 'cloudoff' : 'alert'} size={22} />
      <div className="grow col" style={{ gap: 2 }}>
        <b>{t('loadFailed')}</b>
        <span>{conn ? (c.status === 'no-internet' ? t('loadFailedNet') : t('loadFailedServer')) : error instanceof Error ? error.message : t('error')}</span>
      </div>
      <Button size="sm" icon="refresh" onClick={onRetry}>{t('tryAgain')}</Button>
      {onClose && <Button size="sm" onClick={onClose}>{t('close')}</Button>}
    </div>
  );
}

/**
 * "Couldn't save" / "Couldn't delete" as a Windows message box when the
 * connection drops in the middle: the form stays open with what was typed.
 * Returns the box to render and a function that shows it for an error;
 * it answers false for errors that are not about the connection.
 */
export function useConnectionFailBox(): [ReactNode, (e: unknown, action: 'save' | 'delete', retry: () => void) => boolean] {
  const { t } = useI18n();
  const [shown, setShown] = useState<{ action: 'save' | 'delete'; retry: () => void } | null>(null);
  const box = shown && (
    <MessageBox kind="error" title={t(shown.action === 'save' ? 'saveFailed' : 'deleteFailed')} heading={t(shown.action === 'save' ? 'saveFailed' : 'deleteFailed')}
      onClose={() => setShown(null)}
      buttons={[
        { label: t('tryAgain'), primary: true, onClick: () => { const r = shown.retry; setShown(null); r(); } },
        { label: t('close'), focus: true, onClick: () => setShown(null) },
      ]}>
      {t(shown.action === 'save' ? 'saveFailedBody' : 'deleteFailedBody')}
    </MessageBox>
  );
  const show = (e: unknown, action: 'save' | 'delete', retry: () => void) => {
    if (!isConnectionError(e)) return false;
    setShown({ action, retry });
    return true;
  };
  return [box, show];
}
