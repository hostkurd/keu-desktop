import { useCallback, useEffect, useRef, useState } from 'react';
import { ApiError, api, inTauri, serverUrl } from '../lib/api';
import { ComputerActivate, ComputerBlocked, ComputerPending, LicenseStopped, useLicense, useLicenseText } from '../lib/license';
import { deviceToken, setDeviceToken } from '../lib/device';
import { useAuth } from '../lib/auth';
import { useI18n } from '../lib/i18n';
import { closeWindow, dragWindow, minimizeWindow } from '../lib/window';
import { ServerDialog } from '../shell/ServerDialog';
import { Button, Checkbox, Field } from '../ui/controls';
import { Icon } from '../ui/Icon';
import { APP_VERSION } from '../version';

/**
 * The sign-in window: small, fixed size, moved by dragging any empty part.
 * Email and password are always typed left to right, in both languages.
 */
export function LoginPage() {
  const { t, lang, setLang } = useI18n();
  const { signIn, notice } = useAuth();
  const [email, setEmail] = useState(() => localStorage.getItem('keu.lastEmail') ?? '');
  const [password, setPassword] = useState('');
  const [show, setShow] = useState(false);
  const [remember, setRemember] = useState(true);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [server, setServer] = useState(false);
  const host = serverUrl().startsWith('/') ? location.host : serverUrl().replace(/^https?:\/\//, '').split('/')[0];

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError('');
    try {
      await signIn(email.trim(), password);
      if (remember) localStorage.setItem('keu.lastEmail', email.trim());
      else localStorage.removeItem('keu.lastEmail');
    } catch (err) {
      if (err instanceof ApiError && err.status === 0) setError(t('networkError'));
      else if (err instanceof ApiError && err.status === 429) setError(t('tooManyTries'));
      else if (err instanceof ApiError && err.message === 'tokenRejected') setError(t('tokenRejected'));
      else if (err instanceof ApiError && err.status >= 500) setError(t('serverError'));
      else setError(t('wrongLogin'));
    } finally {
      setBusy(false);
    }
  };

  const license = useLicense();
  const [checking, setChecking] = useState(false);
  const recheck = async () => {
    setChecking(true);
    try {
      await api.post('/license/check');
    } catch {
      // The answer below says what is wrong.
    } finally {
      await license.refetch();
      setChecking(false);
    }
  };

  const w = useLicenseText();
  const refetchLicense = license.refetch;
  const pendingCheck = useCallback(() => void refetchLicense(), [refetchLicense]);
  const cancelRequest = async () => {
    try {
      if (deviceToken()) await api.delete('/license/devices/request');
    } finally {
      await setDeviceToken(null);
      lastStatus.current = 'missing';
      await license.refetch();
    }
  };
  // A request that disappears while this window waits was refused by a Super Admin.
  const deviceStatus = license.data?.device?.status;
  const lastStatus = useRef(deviceStatus);
  const [refused, setRefused] = useState(false);
  useEffect(() => {
    if (lastStatus.current === 'pending' && deviceStatus === 'missing') setRefused(true);
    if (deviceStatus === 'pending' || deviceStatus === 'active') setRefused(false);
    lastStatus.current = deviceStatus;
  }, [deviceStatus]);

  const message = error || (notice === 'sessionEnded' ? t('sessionEnded') : notice === 'idle' ? t('lockedIdle') : '');

  return (
    <div className="login" onMouseDown={dragWindow}>
      <aside className="login-brand">
        <img src="/logo.svg" alt="" className="login-logo" onError={(e) => ((e.target as HTMLImageElement).style.display = 'none')} />
        <div className="login-name">یەکێتی ئەندازیارانی کوردستان</div>
        <div className="login-name-en ltr">Kurdistan Engineers Union</div>
        <div className="login-about">{t('appAbout')}</div>
        <div className="login-foot">
          <span className="ltr">v{APP_VERSION}</span>
          <span className="ltr">© {new Date().getFullYear()} KEU</span>
        </div>
      </aside>

      <main className="login-main">
        <div className="login-top">
          <button type="button" className="login-lang" onClick={() => setLang(lang === 'ku' ? 'en' : 'ku')}>
            <Icon name="globe" size={15} />
            {lang === 'ku' ? 'English' : 'کوردی'}
          </button>
          {inTauri && (
            <span className="login-wctl ltr">
              <button type="button" aria-label={t('minimize')} onClick={minimizeWindow}>&#8212;</button>
              <button type="button" className="close" aria-label={t('closeApp')} onClick={closeWindow}>&#10005;</button>
            </span>
          )}
        </div>

        <div className="login-body">
        {license.data && license.data.status !== 'missing' && !license.data.usable ? <LicenseStopped license={license.data} checking={checking} onCheck={() => void recheck()} />
          : license.data?.enabled && license.data.device?.status === 'blocked' ? <ComputerBlocked license={license.data} checking={checking} onCheck={() => void recheck()} />
          : license.data?.enabled && license.data.device?.status === 'pending' ? <ComputerPending license={license.data} onCheck={pendingCheck} onCancel={() => void cancelRequest()} />
          : license.data?.enabled && license.data.device && license.data.device.status !== 'active' ? <ComputerActivate license={license.data} onDone={() => void recheck()} error={refused ? w('pcRejectedText') : undefined} />
          : (
        <form className="login-form" onSubmit={submit}>
          <div>
            <h1>{t('signIn')}</h1>
            <p className="muted">{t('signInHint')}</p>
          </div>

          <Field label={t('email')} required>
            {(id) => (
              <span className="login-input">
                <Icon name="mail" size={16} />
                <input id={id} className="input" dir="ltr" value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="username" spellCheck={false} autoFocus={!email} required />
              </span>
            )}
          </Field>

          <Field label={t('password')} required>
            {(id) => (
              <span className="login-input">
                <Icon name="lock" size={16} />
                <input
                  id={id}
                  className="input"
                  dir="ltr"
                  type={show ? 'text' : 'password'}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  autoComplete="current-password"
                  autoFocus={!!email}
                  required
                />
                <button type="button" className="reveal" aria-label={t('showPassword')} aria-pressed={show} title={t('showPassword')} onClick={() => setShow(!show)}>
                  <Icon name="eye" size={16} />
                </button>
              </span>
            )}
          </Field>

          <Checkbox label={t('rememberMe')} checked={remember} onValue={setRemember} />

          {message && (
            <div role="alert" className="login-alert">
              <Icon name="alert" size={16} />
              <span>{message}</span>
            </div>
          )}

          <Button type="submit" variant="primary" size="lg" busy={busy}>{t('signIn')}</Button>
        </form>
        )}
        </div>

        <div className="login-server">
          <span className="dot" />
          <span className="grow">{t('server')}: <span className="ltr">{host}</span></span>
          <button type="button" onClick={() => setServer(true)}>{t('change')}</button>
        </div>
      </main>
      {server && <ServerDialog onClose={() => setServer(false)} />}
    </div>
  );
}
