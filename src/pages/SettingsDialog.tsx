import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from 'react';
import { ApiError, DEFAULT_SERVER, inTauri, request, serverUrl, setServerUrl } from '../lib/api';
import { useAuth } from '../lib/auth';
import { useI18n, type Key } from '../lib/i18n';
import { IDLE_LOCKS, PAGE_SIZES, PHOTO_SIDES, SCAN_DPIS, TEXT_SIZES, useSettings } from '../lib/settings';
import { canScan, listScanners, type Scanner } from './documents/docs';
import { Button, Checkbox, Chip, Segmented, SelectField, Spinner, TextArea, TextField } from '../ui/controls';
import { footerLines, useReportSettings, useSaveReportSettings, type ReportSettings } from '../lib/reportSettings';
import { Foot } from './reports/Pages';
import { PasswordDialog } from './PasswordDialog';
import { Icon, type IconName } from '../ui/Icon';
import { Avatar, NavItem } from '../ui/layout';
import { getTools, removeTools, TOOL_MB, useTools } from '../ui/photoTools';
import { Dialog, SectionTitle, SideLayout, useToast } from '../ui/popups';
import { BranchesPage, HeadOfficePage, PaperPage } from './letters/Offices';
import { NumberingPage, RecipientsPage } from './letters/LetterSetup';
import { StylesPage } from './letters/Styles';
import { TaxRatesPage } from './projects/TaxRatesPage';
import { useLetterText, type LtKey } from './letters/text';
import { errorOf } from './letters/letters';
import { SaveButtons, useSaverHost } from './settingsSave';

type OfficePage = 'keu-head' | 'keu-branches';
type LetterPage = 'lt-styles' | 'lt-paper' | 'lt-recipients' | 'lt-numbering';
/** 'letters' opens the first Letters page. */
export type Section = 'general' | 'files' | 'reports' | 'letters' | OfficePage | LetterPage | 'tax-rates' | 'connection' | 'account';
/** `permission`: the section shows only to users who have it ("*" = Super Admin only). */
const SECTIONS: { key: Exclude<Section, 'letters' | OfficePage | LetterPage>; label: Key; icon: IconName; hint: Key; permission?: string }[] = [
  { key: 'general', label: 'general', icon: 'gear', hint: 'settingsGeneralHint' },
  { key: 'files', label: 'dmFilesSettings', icon: 'scanner', hint: 'dmFilesSettingsHint' },
  { key: 'reports', label: 'reportSettings', icon: 'print', hint: 'reportSettingsHint', permission: 'reports.settings' },
  // Bureau tax prices: shown under General settings (Khalat, 2026-12-24).
  { key: 'tax-rates', label: 'taxRates', icon: 'money', hint: 'taxRatesHint', permission: 'taxes.rates' },
  // The server address: Super Admin only (Khalat, 2026-12-14).
  { key: 'connection', label: 'connection', icon: 'link', hint: 'settingsConnectionHint', permission: '*' },
  { key: 'account', label: 'myAccount', icon: 'user', hint: 'settingsAccountHint' },
];
type Page<K> = { key: K; label: LtKey; icon: IconName; hint: LtKey };
/**
 * General settings: the people of the union, shared by letters and printed
 * forms (Khalat 2026-12-22). Same permissions as the letter settings.
 */
const OFFICE_PAGES: Page<OfficePage>[] = [
  { key: 'keu-head', label: 'ltPgHead', icon: 'stamp', hint: 'ltPgHeadHint' },
  { key: 'keu-branches', label: 'ltBranches', icon: 'building', hint: 'ltPgBranchesHint' },
];
/**
 * Letters: every letter setting in one group (0.6.0). Anyone who can see
 * letters can open them; only "Letters setup" (letters.templates) can change them.
 */
const LETTER_PAGES: Page<LetterPage>[] = [
  { key: 'lt-styles', label: 'ltStyles', icon: 'image', hint: 'ltPgStylesHint' },
  { key: 'lt-paper', label: 'ltPaper', icon: 'print', hint: 'ltPgPaperHint' },
  { key: 'lt-recipients', label: 'ltRecipients', icon: 'building', hint: 'ltRecipientsHint' },
  { key: 'lt-numbering', label: 'ltPgNumbering', icon: 'tag', hint: 'ltPgNumberingHint' },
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

/** This computer's settings, the letters setup, the server address, the signed-in account and the app version. */
function SettingsDialog({ initial, onClose }: { initial: Section; onClose: () => void }) {
  const { t } = useI18n();
  const l = useLetterText();
  const { can } = useAuth();
  const sections = SECTIONS.filter((s) => !s.permission || can(s.permission));
  const letters = can('letters.view') ? LETTER_PAGES : [];
  const offices = can('letters.view') ? OFFICE_PAGES : [];
  const pages: Page<OfficePage | LetterPage>[] = [...offices, ...letters];
  const known = (s: Section) => sections.some((x) => x.key === s) || pages.some((x) => x.key === s);
  const first: Section = initial === 'letters' ? 'lt-styles' : initial;
  const [section, setSection] = useState<Section>(known(first) ? first : 'general');
  const host = useSaverHost(l('ltOfficeSaved'), (e) => errorOf(e, t('error')));
  const Provider = host.Provider;
  const go = (s: Section) => { host.clear(); setSection(s); };
  const page = pages.find((x) => x.key === section);
  const cur = sections.find((s) => s.key === section) ?? (page ? null : sections[0]);
  // Groups that fold (Khalat 2026-12-18); each PC remembers which are folded. The open page's group always shows.
  const [folded, setFolded] = useState<Record<string, boolean>>(() => {
    try { return JSON.parse(localStorage.getItem('keu.settings.nav') ?? '{}') as Record<string, boolean>; } catch { return {}; }
  });
  const fold = (k: string) => setFolded((f) => { const n = { ...f, [k]: !(f[k] ?? false) }; if (!n[k]) delete n[k]; localStorage.setItem('keu.settings.nav', JSON.stringify(n)); return n; });
  type Item = { key: Section; label: string; icon: IconName };
  const pick = (keys: Section[]): Item[] => sections.filter((s) => keys.includes(s.key)).map((s) => ({ key: s.key, label: t(s.label), icon: s.icon }));
  const items = (list: Page<OfficePage | LetterPage>[]): Item[] => list.map((s) => ({ key: s.key, label: l(s.label), icon: s.icon }));
  const groups: { key: string; label: string; icon: IconName; items: Item[]; always?: boolean }[] = [
    { key: 'pc', label: t('setGrThisPc'), icon: 'monitor', items: pick(['general', 'files']) },
    { key: 'keu', label: t('setGrGeneral'), icon: 'building', items: [...items(offices), ...pick(['tax-rates'])] },
    { key: 'letters', label: l('ltLetters'), icon: 'letter', items: items(letters), always: true },
    { key: 'system', label: t('setGrOffice'), icon: 'gear', items: pick(['reports', 'connection']) },
    { key: 'account', label: t('myAccount'), icon: 'user', items: pick(['account']) },
  ];

  return (
    <Dialog
      title={t('settings')}
      icon="gear"
      // One size for every page (a window does not change size when you move between pages).
      width={1240}
      height={800}
      bare
      onClose={onClose}
      footer={host.saver
        ? <><SaveButtons saver={host.saver} busy={host.busy} onSave={() => void host.save()} unsavedText={l('ltUnsaved')} /><Button onClick={onClose}>{t('close')}</Button></>
        : <><span className="muted small">{page ? '' : t('settingsSaved')}</span><span className="grow" /><Button variant="primary" onClick={onClose}>{t('close')}</Button></>}
    >
      <SideLayout fill={!!page} nav={<>
        {groups.map((g) => {
          if (g.items.length === 0) return null;
          if (g.items.length === 1 && !g.always) return <NavItem key={g.key} icon={g.items[0].icon} label={g.items[0].label} active={section === g.items[0].key} onClick={() => go(g.items[0].key)} />;
          const open = !folded[g.key] || g.items.some((x) => x.key === section);
          return (
            <div key={g.key} className="nav-fold">
              <button type="button" className={`nav-group ${open ? 'open' : ''}`} aria-expanded={open} onClick={() => fold(g.key)}>
                <Icon name={g.icon} size={16} /><span className="grow">{g.label}</span><Icon name="chevd" size={14} />
              </button>
              {open && g.items.map((s) => <div key={s.key} className="nav-sub"><NavItem label={s.label} active={section === s.key} onClick={() => go(s.key)} /></div>)}
            </div>
          );
        })}
      </>}>
        {page ? <SectionTitle icon={page.icon} title={l(page.label)} hint={l(page.hint)} /> : cur && <SectionTitle icon={cur.icon} title={t(cur.label)} hint={t(cur.hint)} />}
        <Provider>
          {section === 'general' && <General />}
          {section === 'files' && <FilesSettings />}
          {section === 'reports' && cur?.key === 'reports' && <ReportsSettings />}
          {section === 'connection' && cur?.key === 'connection' && <Connection />}
          {section === 'account' && <Account />}
          {section === 'tax-rates' && cur?.key === 'tax-rates' && <TaxRatesPage />}
          {section === 'keu-head' && <HeadOfficePage />}
          {section === 'keu-branches' && <BranchesPage />}
          {section === 'lt-styles' && <StylesPage />}
          {section === 'lt-paper' && <PaperPage />}
          {section === 'lt-recipients' && <RecipientsPage />}
          {section === 'lt-numbering' && <NumberingPage />}
        </Provider>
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
  const toast = useToast();
  const tools = useTools();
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
        <Checkbox label={t('on')} checked={s.onePdf} onValue={(v) => s.update({ onePdf: v, onePdfChosen: true })} />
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
      {inTauri && <Row title={t('toolRow')} hint={t('toolRowHint')}>
        <div className="row" style={{ gap: 8 }}>
          {tools.state === 'ready'
            ? <><span className="chip ok">{t('toolReady')} · <span className="ltr">{TOOL_MB} MB</span></span><Button size="sm" icon="trash" onClick={() => removeTools().catch((e) => toast(String(e), 'bad'))}>{t('toolRemove')}</Button></>
            : <>
                <span className="muted small">{tools.state === 'loading' ? <span className="ltr">{Math.min(tools.done, TOOL_MB).toFixed(1)} / {TOOL_MB} MB</span> : tools.state === 'failed' ? t(tools.disk ? 'toolDiskShort' : 'toolFailedShort') : tools.state === 'missing' ? t('toolMissing') : null}</span>
                <Button size="sm" icon="download" busy={tools.state === 'loading'} disabled={tools.state === 'unknown'} onClick={() => void getTools()}>{t('toolDownload')}</Button>
              </>}
        </div>
      </Row>}
      <Row title={t('dmCamera')} hint={t('dmCameraHint')}>
        <div style={{ width: 260 }}>
          <SelectField aria-label={t('dmCamera')} value={s.cameraId} onValue={(v) => s.update({ cameraId: v })}
            options={[{ value: '', label: t('dmDefaultCamera') }, ...cameras.filter((c) => c.deviceId).map((c, i) => ({ value: c.deviceId, label: c.label || `${t('dmCamera')} ${i + 1}` }))]} />
        </div>
      </Row>
    </>
  );
}

/** The report footer, kept on the server for every computer (permission reports.settings). */
function ReportsSettings() {
  const { t } = useI18n();
  const toast = useToast();
  const query = useReportSettings();
  const save = useSaveReportSettings();
  const [form, setForm] = useState<ReportSettings | null>(null);
  const [busy, setBusy] = useState(false);
  const [preview, setPreview] = useState<'ku' | 'en'>('ku');
  useEffect(() => { if (query.data && !form) setForm(query.data); }, [query.data, form]);
  if (!form) return query.isError ? <p className="muted">{t('error')}</p> : <Spinner />;

  const lines = (v: string | null) => (v ?? '').split('\n').filter((l) => l.trim() !== '').length;
  const tooMany = (v: string | null) => (lines(v) > 3 ? t('footerTooManyLines') : undefined);
  const saved = query.data;
  const changed = !!saved && (['footer_ku', 'footer_en', 'footer_page'] as const).some((k) => (form[k] || null) !== (saved[k] || null));
  const set = (patch: Partial<ReportSettings>) => setForm({ ...form, ...patch });
  const submit = async () => {
    setBusy(true);
    try {
      setForm(await save(form));
      toast(t('saved'));
    } catch (e) {
      toast(e instanceof ApiError ? e.message : t('error'), 'bad');
    } finally {
      setBusy(false);
    }
  };
  const shown = footerLines(form, preview);

  return (
    <>
      <div className="col" style={{ gap: 12 }}>
        <TextArea label={t('footerKu')} rows={3} style={{ resize: 'none' }} value={form.footer_ku ?? ''} onValue={(v) => set({ footer_ku: v })} error={tooMany(form.footer_ku)} />
        <TextArea label={t('footerEn')} rows={3} style={{ resize: 'none' }} dir="ltr" value={form.footer_en ?? ''} onValue={(v) => set({ footer_en: v })} error={tooMany(form.footer_en)} />
        <span className="muted small">{t('footerHint')}</span>
        <div className="row" style={{ gap: 18 }}>
          <Checkbox label={t('footerPage')} checked={form.footer_page} onValue={(v) => set({ footer_page: v })} />
          <span className="grow" />
          <Button variant="primary" busy={busy} disabled={!changed || !!tooMany(form.footer_ku) || !!tooMany(form.footer_en)} onClick={() => void submit()}>{t('save')}</Button>
        </div>
      </div>
      <div className="row" style={{ gap: 8, margin: '16px 0 6px' }}>
        <b className="small">{t('footerPreview')}</b>
        <span className="grow" />
        <div style={{ width: 180 }}>
          <Segmented label={t('footerPreview')} value={preview} onValue={(v) => setPreview(v as 'ku' | 'en')} options={[{ value: 'ku', label: 'کوردی' }, { value: 'en', label: 'English' }]} />
        </div>
      </div>
      <div className="rp-foot-sample" dir={preview === 'ku' ? 'rtl' : 'ltr'}>
        <Foot meta={{ date: '', preparedBy: '', dateLabel: '', preparedLabel: '', pageWord: preview === 'ku' ? 'پەڕەی' : 'Page', ofWord: preview === 'ku' ? 'لە' : 'of', footer: shown, footerPage: form.footer_page }}
          page={1} pages={3} />
      </div>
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
  const [pw, setPw] = useState(false);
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
      <Row title={t('pwTitle')} hint={t('pwRule')}>
        <Button icon="key" onClick={() => setPw(true)}>{t('pwMenu')}</Button>
      </Row>
      {pw && <PasswordDialog onClose={() => setPw(false)} />}
    </>
  );
}
