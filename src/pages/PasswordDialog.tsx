import { useState } from 'react';
import { api, ApiError } from '../lib/api';
import { useI18n } from '../lib/i18n';
import { Button, Checkbox, TextField } from '../ui/controls';
import { Icon } from '../ui/Icon';
import { Dialog, useToast } from '../ui/popups';

/** 0-4: length, upper and lower case, digits, other signs. */
function strength(p: string): number {
  if (p.length < 10) return p.length ? 1 : 0;
  let s = 2;
  if (/[a-z]/.test(p) && /[A-Z]/.test(p)) s++;
  if (/\d/.test(p) && /[^A-Za-z0-9]/.test(p)) s++;
  if (p.length >= 16) s = Math.min(4, s + 1);
  return Math.min(4, s);
}

/** The signed-in user changes their own password (title bar user menu, Settings > My account). */
export function PasswordDialog({ onClose }: { onClose: () => void }) {
  const { t, number } = useI18n();
  const toast = useToast();
  const [current, setCurrent] = useState('');
  const [next, setNext] = useState('');
  const [again, setAgain] = useState('');
  const [show, setShow] = useState(false);
  const [others, setOthers] = useState(true);
  const [busy, setBusy] = useState(false);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const level = strength(next);
  const mismatch = again !== '' && again !== next;
  const ready = current !== '' && next.length >= 10 && again === next;

  const save = async () => {
    if (!ready || busy) return;
    setBusy(true);
    setErrors({});
    try {
      const r = await api.put<{ data: { signed_out: number } }>('/auth/password', { current_password: current, password: next, sign_out_others: others });
      toast(r.data.signed_out > 0 ? t('pwChangedOthers').replace('{n}', number(r.data.signed_out)) : t('pwChanged'));
      onClose();
    } catch (e) {
      if (e instanceof ApiError && e.status === 422) {
        setErrors({ current: e.field('current_password') ? t('pwWrongCurrent') : '', next: e.field('password') ?? '' });
      } else toast(e instanceof ApiError ? e.message : t('error'), 'bad');
    } finally { setBusy(false); }
  };

  const type = show ? 'text' : 'password';
  return (
    <Dialog icon="key" title={t('pwTitle')} width={480} closeOnOverlay={false} onClose={onClose}
      footer={<>
        <span className="grow" />
        <Button onClick={onClose}>{t('cancel')}</Button>
        <Button variant="primary" icon="check" busy={busy} disabled={!ready} onClick={() => void save()}>{t('pwSave')}</Button>
      </>}>
      <form className="col" style={{ gap: 12 }} onSubmit={(e) => { e.preventDefault(); void save(); }}>
        <TextField label={t('pwCurrent')} type={type} ltr autoFocus autoComplete="current-password" value={current} onValue={setCurrent} error={errors.current || undefined} required />
        <TextField label={t('pwNew')} type={type} ltr autoComplete="new-password" value={next} onValue={setNext} error={errors.next || undefined} hint={t('pwRule')} required />
        <div className={`pw-meter l${level}`} aria-hidden><i /><i /><i /><i /><span>{next ? t(['', 'pwWeak', 'pwFair', 'pwGood', 'pwStrong'][level] as 'pwWeak') : ''}</span></div>
        <TextField label={t('pwAgain')} type={type} ltr autoComplete="new-password" value={again} onValue={setAgain} error={mismatch ? t('pwMismatch') : undefined} required />
        <div className="row" style={{ justifyContent: 'space-between' }}>
          <Checkbox label={t('pwShow')} checked={show} onValue={setShow} />
        </div>
        <div className="pw-note">
          <Checkbox label={t('pwSignOutOthers')} checked={others} onValue={setOthers} />
          <span className="muted small"><Icon name="info" size={13} /> {t('pwSignOutHint')}</span>
        </div>
        <button type="submit" hidden />
      </form>
    </Dialog>
  );
}
