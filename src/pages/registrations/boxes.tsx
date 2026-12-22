import { useEffect, useState } from 'react';
import { ApiError, api, type Single } from '../../lib/api';
import { useI18n } from '../../lib/i18n';
import { Button, TextArea, TextField } from '../../ui/controls';
import { Dialog, MessageBox, useToast } from '../../ui/popups';
import { getRegistration, useFormNames, useRefreshRegistrations, type FormNames, type Registration, type RegistrationRow } from './api';
import { digits } from './FormFields';
import { useRgText } from './text';

/** The small windows of the Pre-registration section. */

/** Runs a request, refreshes the lists and closes; a failure shows and keeps the window open. */
function useAct(done: () => void) {
  const { t } = useI18n();
  const toast = useToast();
  const refresh = useRefreshRegistrations();
  const [busy, setBusy] = useState(false);
  const act = async (work: () => Promise<unknown>, message: string) => {
    if (busy) return;
    setBusy(true);
    try {
      await work();
      await refresh();
      toast(message);
      done();
    } catch (e) {
      toast(e instanceof ApiError ? e.message : t('error'), 'bad');
      setBusy(false);
    }
  };
  return { busy, act };
}

export function RejectBox({ r, onClose, onDone }: { r: RegistrationRow; onClose: () => void; onDone: () => void }) {
  const w = useRgText();
  const [why, setWhy] = useState('');
  const { busy, act } = useAct(onDone);
  return (
    <Dialog icon="void" iconTone="red" title={w('rejTitle')} width={480} onClose={onClose} closeOnOverlay={false}
      footer={<><span className="grow" /><Button onClick={onClose}>{w('cancel')}</Button>
        <Button variant="primary" busy={busy} disabled={!why.trim()} onClick={() => void act(() => api.post(`/registrations/${r.id}/reject`, { reason: why.trim() }), w('rejectedMsg'))}>{w('save')}</Button></>}>
      <div className="col" style={{ gap: 12 }}>
        <div className="pr-act-who"><span className="ltr muted">{r.form_no}</span><b>{r.full_name}</b></div>
        <TextArea label={w('rejWhy')} required autoFocus rows={3} maxLength={500} value={why} onValue={setWhy} />
        <span className="muted small">{w('rejHint')}</span>
      </div>
    </Dialog>
  );
}

export function DeleteBox({ r, onClose }: { r: RegistrationRow; onClose: () => void }) {
  const w = useRgText();
  const { busy, act } = useAct(onClose);
  return (
    <MessageBox kind="warning" title={w('delTitle')} onClose={onClose}
      buttons={[{ label: w('del'), onClick: () => void act(() => api.delete(`/registrations/${r.id}`), w('deleted')), primary: true, busy }, { label: w('cancel'), onClick: onClose, focus: true }]}>
      <p>{w('delAsk')}</p>
      <p><b><bdi dir="ltr">{r.form_no}</bdi> · {r.full_name}</b></p>
      <p className="muted small">{w('delHint')}</p>
    </MessageBox>
  );
}

/** Who signs: printed under "Secretary" and "President" on every form. */
export function NamesDialog({ onClose }: { onClose: () => void }) {
  const w = useRgText();
  const saved = useFormNames().data;
  const [v, setV] = useState({ secretary: '', president: '' });
  useEffect(() => { if (saved) setV({ secretary: saved.secretary ?? '', president: saved.president ?? '' }); }, [saved]);
  const { busy, act } = useAct(onClose);
  return (
    <Dialog icon="edit" title={w('names')} width={480} onClose={onClose} closeOnOverlay={false}
      footer={<><span className="grow" /><Button onClick={onClose}>{w('cancel')}</Button>
        <Button variant="primary" icon="check" busy={busy} disabled={!saved}
          onClick={() => void act(() => api.put<Single<FormNames>>('/registrations/settings', { secretary: v.secretary.trim() || null, president: v.president.trim() || null }), w('saved'))}>{w('save')}</Button></>}>
      <div className="col" style={{ gap: 12 }}>
        <TextField label={w('secretary')} dir="rtl" maxLength={100} value={v.secretary} onValue={(secretary) => setV({ ...v, secretary })} />
        <TextField label={w('president')} dir="rtl" maxLength={100} value={v.president} onValue={(president) => setV({ ...v, president })} />
        <span className="muted small">{w('namesHint')}</span>
      </div>
    </Dialog>
  );
}

/**
 * Finds a form by its QR code or number. Only the digits count: with a
 * Kurdish keyboard the scanner types other letters than "KEU-REG:P-".
 */
export function ScanBox({ onClose, onFound }: { onClose: () => void; onFound: (r: Registration) => void }) {
  const w = useRgText();
  const { t } = useI18n();
  const [text, setText] = useState('');
  const [error, setError] = useState<string>();
  const [busy, setBusy] = useState(false);
  const find = async () => {
    const id = Number(digits(text));
    if (!id || busy) return;
    setBusy(true);
    try {
      onFound(await getRegistration(id));
    } catch (e) {
      setError(e instanceof ApiError && e.status === 404 ? w('scanNone') : e instanceof ApiError ? e.message : t('error'));
      setText('');
    } finally {
      setBusy(false);
    }
  };
  return (
    <Dialog icon="qr" iconTone="violet" title={w('scanTitle')} width={440} onClose={onClose}
      footer={<><span className="grow" /><Button onClick={onClose}>{w('cancel')}</Button><Button variant="primary" busy={busy} disabled={!digits(text)} onClick={() => void find()}>{w('openForm')}</Button></>}>
      <div className="col" style={{ gap: 12 }}>
        <TextField label={w('no')} ltr autoFocus placeholder="P-00041" value={text} error={error} onValue={(x) => { setText(x); setError(undefined); }}
          onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); void find(); } }} />
        <span className="muted small">{w('scanHint')}</span>
      </div>
    </Dialog>
  );
}
