import { useState } from 'react';
import { DEFAULT_SERVER, inTauri, serverUrl, setServerUrl } from '../lib/api';
import { useI18n } from '../lib/i18n';
import { Button, TextField } from '../ui/controls';
import { Dialog } from '../ui/popups';

/** The API address. Only the installed app can change it; the browser build always uses /api/v1. */
export function ServerDialog({ onClose }: { onClose: () => void }) {
  const { t } = useI18n();
  const [url, setUrl] = useState(inTauri ? serverUrl() : DEFAULT_SERVER);
  const save = () => {
    setServerUrl(url);
    onClose();
    window.location.reload();
  };
  return (
    <Dialog
      title={t('serverSettings')}
      icon="gear"
      width={480}
      onClose={onClose}
      footer={
        <>
          <Button onClick={() => setUrl(DEFAULT_SERVER)}>{t('reset')}</Button>
          <span className="grow" />
          <Button onClick={onClose}>{t('cancel')}</Button>
          <Button variant="primary" onClick={save} disabled={!inTauri}>{t('save')}</Button>
        </>
      }
    >
      <TextField label={t('server')} hint={t('serverHint')} value={url} onValue={setUrl} ltr disabled={!inTauri} />
    </Dialog>
  );
}
