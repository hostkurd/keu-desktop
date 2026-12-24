import { useState } from 'react';
import { ApiError, api } from '../../lib/api';
import { useI18n } from '../../lib/i18n';
import { Button, TextArea, TextField } from '../../ui/controls';
import { Dialog, MessageBox, useToast } from '../../ui/popups';
import { getRegistration, useRefreshRegistrations, type Registration, type RegistrationRow } from './api';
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

/**
 * The form number in a typed number ("P-00041", "41") or a scanned QR code:
 * the address of the public page, which ends in "?P-00041", or "KEU-REG:P-00041"
 * on older forms. Only the last digits count: with a Kurdish keyboard the
 * scanner types other letters.
 */
const formNumber = (text: string) => digits(text.match(/[\d٠-٩۰-۹]+(?=[^\d٠-٩۰-۹]*$)/)?.[0] ?? '');

/** Finds a form by its QR code or number. */
export function ScanBox({ onClose, onFound }: { onClose: () => void; onFound: (r: Registration) => void }) {
  const w = useRgText();
  const { t } = useI18n();
  const [text, setText] = useState('');
  const [error, setError] = useState<string>();
  const [busy, setBusy] = useState(false);
  const find = async () => {
    const id = Number(formNumber(text));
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
      footer={<><span className="grow" /><Button onClick={onClose}>{w('cancel')}</Button><Button variant="primary" busy={busy} disabled={!formNumber(text)} onClick={() => void find()}>{w('openForm')}</Button></>}>
      <div className="col" style={{ gap: 12 }}>
        <TextField label={w('no')} ltr autoFocus placeholder="P-00041" value={text} error={error} onValue={(x) => { setText(x); setError(undefined); }}
          onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); void find(); } }} />
        <span className="muted small">{w('scanHint')}</span>
      </div>
    </Dialog>
  );
}
