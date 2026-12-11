import { useState } from 'react';
import { ApiError, serverUrl } from '../lib/api';
import { useAuth } from '../lib/auth';
import { useI18n } from '../lib/i18n';
import { ServerDialog } from '../shell/ServerDialog';
import { Button, Checkbox, Segmented, TextField } from '../ui/controls';
import { Icon } from '../ui/Icon';
import { APP_VERSION } from '../version';

export function LoginPage() {
  const { t, lang, setLang } = useI18n();
  const { signIn } = useAuth();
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
      else setError(t('wrongLogin'));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div style={{ height: '100vh', display: 'flex', background: '#fff' }}>
      <div style={{ flex: 1, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '0 clamp(32px, 6vw, 96px)' }}>
      <form onSubmit={submit} style={{ width: '100%', maxWidth: 440, display: 'flex', flexDirection: 'column', gap: 20 }}>
        <div className="row" style={{ alignItems: 'flex-start' }}>
          <div className="col grow" style={{ gap: 4 }}>
            <h1 style={{ margin: 0, fontSize: 24 }}>{t('signIn')}</h1>
            <span className="muted">{t('signInHint')}</span>
          </div>
          <div style={{ width: 170 }}>
            <Segmented label={t('language')} value={lang} onValue={setLang} options={[{ value: 'ku', label: 'کوردی' }, { value: 'en', label: 'English' }]} />
          </div>
        </div>
        <TextField label={t('email')} value={email} onValue={setEmail} ltr style={{ height: 40, textAlign: 'start' }} autoComplete="username" autoFocus={!email} required />
        <div className="field">
          <label htmlFor="pw">{t('password')}</label>
          <span style={{ position: 'relative', display: 'block' }}>
            <input
              id="pw"
              className="input"
              type={show ? 'text' : 'password'}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              autoComplete="current-password"
              autoFocus={!!email}
              required
              style={{ height: 40, paddingInlineEnd: 40, direction: 'ltr' }}
            />
            <button type="button" className="iconbtn" aria-label={t('showPassword')} aria-pressed={show} onClick={() => setShow(!show)} style={{ position: 'absolute', insetInlineEnd: 5, top: 5 }}>
              <Icon name="eye" />
            </button>
          </span>
        </div>
        <Checkbox label={t('rememberMe')} checked={remember} onValue={setRemember} />
        {error && (
          <div role="alert" className="row" style={{ padding: '10px 12px', borderRadius: 8, background: 'var(--bad-bg)', color: 'var(--bad)' }}>
            <Icon name="alert" />
            {error}
          </div>
        )}
        <Button type="submit" variant="primary" size="lg" busy={busy}>{t('signIn')}</Button>
        <div className="row" style={{ padding: '10px 12px', borderRadius: 8, background: 'var(--soft)', border: '1px solid var(--line-2)', fontSize: 12.5 }}>
          <span className="dot" />
          <span className="grow">{t('server')}: <span className="ltr">{host}</span></span>
          <button type="button" onClick={() => setServer(true)} style={{ border: 'none', background: 'none', color: 'var(--accent)', cursor: 'pointer' }}>{t('change')}</button>
        </div>
      </form>
      </div>
      <aside style={{ width: 'min(440px, 40vw)', background: 'var(--title)', color: '#fff', display: 'flex', flexDirection: 'column', padding: '48px 44px', gap: 18 }}>
        <img src="/logo.svg" alt="" style={{ width: 220, height: 113, objectFit: "contain", background: "rgba(255,255,255,.96)", borderRadius: 14, padding: 10 }} onError={(e) => ((e.target as HTMLImageElement).style.display = 'none')} />
        <div style={{ fontSize: 26, fontWeight: 700, lineHeight: 1.45 }}>یەکێتی ئەندازیارانی کوردستان</div>
        <div className="ltr" style={{ fontSize: 14, color: '#cfe0f3', textAlign: 'start' }}>Kurdistan Engineers Union</div>
        <div style={{ fontSize: 14, color: '#dbe8f7', lineHeight: 1.8 }}>{t('appAbout')}</div>
        <div className="row" style={{ marginTop: 'auto', fontSize: 12, color: '#b9cfe8' }}>
          <span className="ltr grow">v{APP_VERSION}</span>
          <span>© {new Date().getFullYear()} KEU</span>
        </div>
      </aside>
      {server && <ServerDialog onClose={() => setServer(false)} />}
    </div>
  );
}
