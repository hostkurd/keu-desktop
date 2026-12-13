import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from 'react';
import { ApiError, DEFAULT_SERVER, inTauri, request, serverUrl, setServerUrl } from '../lib/api';
import { useAuth } from '../lib/auth';
import { useI18n, type Key } from '../lib/i18n';
import { IDLE_LOCKS, PAGE_SIZES, PHOTO_SIDES, SCAN_DPIS, TEXT_SIZES, useSettings } from '../lib/settings';
import { canScan, listScanners, type Scanner } from './documents/docs';
import { Button, Checkbox, Chip, Segmented, SelectField, TextField } from '../ui/controls';
import { type IconName } from '../ui/Icon';
import { Avatar, NavItem } from '../ui/layout';
import { Dialog, SectionTitle, SideLayout, useToast } from '../ui/popups';
import { APP_VERSION } from '../version';

export type Section = 'general' | 'files' | 'connection' | 'account' | 'about';
const SECTIONS: { key: Section; label: Key; icon: IconName; hint: Key }[] = [
  { key: 'general', label: 'general', icon: 'gear', hint: 'settingsGeneralHint' },
  { key: 'files', label: 'dmFilesSettings', icon: 'scanner', hint: 'dmFilesSettingsHint' },
  { key: 'connection', label: 'connection', icon: 'link', hint: 'settingsConnectionHint' },
  { key: 'account', label: 'myAccount', icon: 'user', hint: 'settingsAccountHint' },
  { key: 'about', label: 'about', icon: 'alert', hint: 'settingsAboutHint' },
];

type Open = (section?: Section) => void;
const SettingsDialogContext = createContext<Open>(() => {});

/** Opens the settings dialog from anywhere: `useSettingsDialog()('account')`. */
export function useSettingsDialog() {
  return useContext(SettingsDialogContext);
}

export function SettingsDialogProvider({ children }: { children: ReactNode }) {
  const [open, setOpen] = useState<Section | null>(null);
  const show = useCallback<Open>((section = 'general') => setOpen(section), []);
  return (
    <SettingsDialogContext.Provider value={show}>
      {children}
      {open && <SettingsDialog initial={open} onClose={() => setOpen(null)} />}
    </SettingsDialogContext.Provider>
  );
}

/** This computer's settings, the server address, the signed-in account and the app version. */
function SettingsDialog({ initial, onClose }: { initial: Section; onClose: () => void }) {
  const { t } = useI18n();
  const [section, setSection] = useState<Section>(initial);
  const current = SECTIONS.find((s) => s.key === section)!;

  return (
    <Dialog
      title={t('settings')}
      icon="gear"
      width={840}
      height={600}
      bare
      onClose={onClose}
      footer={<><span className="muted small">{t('settingsSaved')}</span><span className="grow" /><Button variant="primary" onClick={onClose}>{t('close')}</Button></>}
    >
      <SideLayout nav={SECTIONS.map((s) => <NavItem key={s.key} icon={s.icon} label={t(s.label)} active={section === s.key} onClick={() => setSection(s.key)} />)}>
        <SectionTitle icon={current.icon} title={t(current.label)} hint={t(current.hint)} />
        {section === 'general' && <General />}
        {section === 'files' && <FilesSettings />}
        {section === 'connection' && <Connection />}
        {section === 'account' && <Account />}
        {section === 'about' && <About />}
      </SideLayout>
    </Dialog>
  );
}

function Row({ title, hint, children }: { title: string; hint?: string; children: React.ReactNode }) {
  return (
    <div className="settings-row">
      <div className="what">
        <b>{title}</b>
        {hint && <span className="muted small">{hint}</span>}
      </div>
      <div style={{ minWidth: 220, display: 'flex', justifyContent: 'flex-end' }}>{children}</div>
    </div>
  );
}

function General() {
  const { t, lang, setLang } = useI18n();
  const s = useSettings();
  const toast = useToast();
  return (
    <>
      <Row title={t('uiLanguage')} hint={t('languageHint')}>
        <div style={{ width: 220 }}>
          <Segmented label={t('language')} value={lang} onValue={setLang} options={[{ value: 'ku', label: 'کوردی' }, { value: 'en', label: 'English' }]} />
        </div>
      </Row>
      <Row title={t('textSize')} hint={t('textSizeHint')}>
        <div style={{ width: 260 }}>
          <Segmented label={t('textSize')} value={String(s.textSize)} onValue={(v) => s.update({ textSize: Number(v) })} options={TEXT_SIZES.map((n) => ({ value: String(n), label: `${n}%` }))} />
        </div>
      </Row>
      <Row title={t('ribbon')} hint={t('ribbonHint')}>
        <Checkbox label={t('showRibbon')} checked={!s.ribbonCollapsed} onValue={(v) => s.update({ ribbonCollapsed: !v })} />
      </Row>
      <Row title={t('rowsPerPage')} hint={t('rowsPerPageHint')}>
        <div style={{ width: 120 }}>
          <SelectField value={String(s.pageSize)} onValue={(v) => s.update({ pageSize: Number(v) })} options={PAGE_SIZES.map((n) => ({ value: String(n), label: String(n) }))} aria-label={t('rowsPerPage')} />
        </div>
      </Row>
      <Row title={t('idleLock')} hint={t('idleLockHint')}>
        <div style={{ width: 160 }}>
          <SelectField value={String(s.idleLock)} onValue={(v) => s.update({ idleLock: Number(v) })} aria-label={t('idleLock')}
            options={IDLE_LOCKS.map((n) => ({ value: String(n), label: n === 0 ? t('never') : `${n} ${t('minutes')}` }))} />
        </div>
      </Row>
      <Row title={t('confirmUnsaved')} hint={t('confirmUnsavedHint')}>
        <Checkbox label={t('on')} checked={s.confirmUnsaved} onValue={(v) => s.update({ confirmUnsaved: v })} />
      </Row>
      <Row title={t('separateWindows')} hint={t('separateWindowsHint')}>
        <Checkbox label={t('on')} checked={s.separateWindows} onValue={(v) => s.update({ separateWindows: v })} />
      </Row>
      <Row title={t('resetSettings')} hint={t('resetSettingsHint')}>
        <Button icon="undo" onClick={() => { s.reset(); toast(t('saved')); }}>{t('reset')}</Button>
      </Row>
    </>
  );
}

/** Scanner, camera and upload options of this computer. */
function FilesSettings() {
  const { t } = useI18n();
  const s = useSettings();
  const [scanners, setScanners] = useState<Scanner[] | null>(null);
  const [cameras, setCameras] = useState<MediaDeviceInfo[]>([]);
  useEffect(() => {
    if (canScan) listScanners().then(setScanners).catch(() => setScanners([]));
    else setScanners([]);
    // Camera names show once the app has had camera access (the camera dialog asks for it).
    navigator.mediaDevices?.enumerateDevices().then((d) => setCameras(d.filter((x) => x.kind === 'videoinput'))).catch(() => {});
  }, []);
  return (
    <>
      <Row title={t('dmOnePdf')} hint={t('dmOnePdfHint')}>
        <Checkbox label={t('on')} checked={s.onePdf} onValue={(v) => s.update({ onePdf: v })} />
      </Row>
      <Row title={t('dmDefaultScanner')} hint={canScan ? t('dmDefaultScannerHint') : t('dmScanDesktopOnly')}>
        <div style={{ width: 260 }}>
          <SelectField aria-label={t('dmDefaultScanner')} value={s.scannerId} onValue={(v) => s.update({ scannerId: v })} disabled={!scanners?.length}
            options={scanners === null ? [{ value: s.scannerId, label: t('dmFindingScanners') }] : scanners.length ? [{ value: '', label: t('dmFirstScanner') }, ...scanners.map((x) => ({ value: x.id, label: x.name }))] : [{ value: '', label: t('dmNoScanner') }]} />
        </div>
      </Row>
      <Row title={t('dmScanResolution')} hint={t('dmScanResolutionHint')}>
        <div style={{ width: 140 }}>
          <SelectField aria-label={t('dmScanResolution')} value={String(s.scanDpi)} onValue={(v) => s.update({ scanDpi: Number(v) })} options={SCAN_DPIS.map((d) => ({ value: String(d), label: `${d} dpi` }))} />
        </div>
      </Row>
      <Row title={t('dmScanColour')}>
        <div style={{ width: 280 }}>
          <Segmented label={t('dmScanColour')} value={s.scanColor} onValue={(v) => s.update({ scanColor: v })} options={[{ value: 'color', label: t('dmColourColour') }, { value: 'gray', label: t('dmColourGrey') }, { value: 'bw', label: t('dmColourBw') }]} />
        </div>
      </Row>
      <Row title={t('dmPhotoSize')} hint={t('dmPhotoSizeHint')}>
        <div style={{ width: 200 }}>
          <SelectField aria-label={t('dmPhotoSize')} value={String(s.photoMaxSide)} onValue={(v) => s.update({ photoMaxSide: Number(v) })} options={PHOTO_SIDES.map((n) => ({ value: String(n), label: n ? `${n} px` : t('dmOriginalSize') }))} />
        </div>
      </Row>
      <Row title={t('dmCamera')} hint={t('dmCameraHint')}>
        <div style={{ width: 260 }}>
          <SelectField aria-label={t('dmCamera')} value={s.cameraId} onValue={(v) => s.update({ cameraId: v })}
            options={[{ value: '', label: t('dmDefaultCamera') }, ...cameras.filter((c) => c.deviceId).map((c, i) => ({ value: c.deviceId, label: c.label || `${t('dmCamera')} ${i + 1}` }))]} />
        </div>
      </Row>
    </>
  );
}

function Connection() {
  const { t } = useI18n();
  const [url, setUrl] = useState(inTauri ? serverUrl() : DEFAULT_SERVER);
  const [test, setTest] = useState<{ ok: boolean; text: string } | null>(null);
  const [testing, setTesting] = useState(false);
  const changed = inTauri && url.trim().replace(/\/+$/, '') !== serverUrl();

  const run = async () => {
    setTesting(true);
    setTest(null);
    const started = performance.now();
    try {
      await request('GET', '/auth/me', { quiet401: true });
      setTest({ ok: true, text: `${t('connectionOk')} (${Math.round(performance.now() - started)} ms)` });
    } catch (e) {
      setTest({ ok: false, text: e instanceof ApiError && e.status === 0 ? t('networkError') : `${t('connectionFailed')}: ${e instanceof Error ? e.message : ''}` });
    } finally {
      setTesting(false);
    }
  };

  return (
    <>
      <div className="settings-row" style={{ alignItems: 'flex-end' }}>
        <div className="grow">
          <TextField label={t('server')} hint={inTauri ? t('serverHint') : t('serverBrowserHint')} value={url} onValue={setUrl} ltr disabled={!inTauri} />
        </div>
      </div>
      <div className="row" style={{ gap: 8, paddingTop: 14, flexWrap: 'wrap' }}>
        <Button icon="refresh" busy={testing} onClick={() => void run()}>{t('testConnection')}</Button>
        {inTauri && <Button onClick={() => setUrl(DEFAULT_SERVER)}>{t('reset')}</Button>}
        <span className="grow" />
        {inTauri && (
          <Button variant="primary" disabled={!changed} onClick={() => { setServerUrl(url); window.location.reload(); }}>{t('saveAndRestart')}</Button>
        )}
      </div>
      {test && (
        <div className="row small" style={{ marginTop: 12, gap: 8 }}>
          <Chip tone={test.ok ? 'ok' : 'bad'}>{test.ok ? t('connected') : t('error')}</Chip>
          <span>{test.text}</span>
        </div>
      )}
    </>
  );
}

function Account() {
  const { t, name } = useI18n();
  const { user, signOut } = useAuth();
  if (!user) return null;
  const all = user.permissions.includes('*');
  return (
    <>
      <div className="row" style={{ gap: 14, paddingBottom: 14, borderBottom: '1px solid var(--line-2)' }}>
        <Avatar name={user.name} size={56} />
        <div className="col grow" style={{ gap: 3 }}>
          <b style={{ fontSize: 16 }}>{user.name}</b>
          <span className="muted ltr" style={{ textAlign: 'start' }}>{user.email}</span>
          <span className="row" style={{ gap: 6 }}>
            <Chip tone="info">{name({ name_ku: user.role.name_ku ?? '', name_en: user.role.name_en })}</Chip>
            {user.job_title && <Chip>{user.job_title}</Chip>}
          </span>
        </div>
        <Button variant="danger" icon="logout" onClick={() => void signOut()}>{t('signOut')}</Button>
      </div>
      <Row title={t('permissions')} hint={all ? t('allPermissions') : t('permissionsHint')}>
        <span />
      </Row>
      {!all && (
        <div className="row" style={{ flexWrap: 'wrap', gap: 6 }}>
          {user.permissions.map((p) => <Chip key={p}><span className="ltr">{p}</span></Chip>)}
        </div>
      )}
      <p className="muted small" style={{ margin: '14px 0 0' }}>{t('passwordByAdmin')}</p>
    </>
  );
}

function About() {
  const { t } = useI18n();
  return (
    <div className="row" style={{ gap: 18, alignItems: 'flex-start' }}>
      <img src="/logo.svg" alt="" style={{ width: 150, height: 78, objectFit: 'contain', border: '1px solid var(--line-2)', borderRadius: 10, padding: 6 }} />
      <div className="col" style={{ gap: 6 }}>
        <b style={{ fontSize: 16 }}>یەکێتی ئەندازیارانی کوردستان</b>
        <span className="muted ltr" style={{ textAlign: 'start' }}>Kurdistan Engineers Union</span>
        <span>{t('appAbout')}</span>
        <span className="row" style={{ gap: 6, marginTop: 6 }}>
          <Chip tone="info"><span className="ltr">v{APP_VERSION}</span></Chip>
          <Chip><span className="ltr">{serverUrl()}</span></Chip>
        </span>
      </div>
    </div>
  );
}
