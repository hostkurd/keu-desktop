import { ImportFolderDialog } from '../pages/documents/ImportFolder';
import { AboutLicense, LicenseBar } from '../lib/license';
import { useEffect, useState } from 'react';
import { type RouteObject, useRoutes } from 'react-router';
import { getCurrentWindow } from '@tauri-apps/api/window';
import { inTauri, serverUrl } from '../lib/api';
import { checkNow, isOffline, onReconnect, useConnection } from '../lib/connection';
import { ConnectionBar, useClock } from '../ui/connection';
import { useAuth } from '../lib/auth';
import { useI18n } from '../lib/i18n';
import { Icon } from '../ui/Icon';
import { Avatar } from '../ui/layout';
import { Dialog, Menu, MessageBox, useMenu, useToast } from '../ui/popups';
import { PasswordDialog } from '../pages/PasswordDialog';
import { ShortcutsDialog, showShortcuts } from './ShortcutsDialog';
import { CommandPalette } from './CommandPalette';
import { DocContext, DocsProvider, useDocs } from './docs';
import { MODULES, moduleOf } from './modules';
import { usePortalCounts } from '../pages/portal/PortalRequestsPage';
import { useRegCounts } from '../pages/registrations/api';
import { RibbonHost } from './ribbon';
import { useSettings } from '../lib/settings';
import { ScreenCrashGuard } from '../ui/CrashGuard';
import { EngineerDialogProvider } from '../pages/engineers/EngineerDialog';
import { BureauDialogProvider } from '../pages/bureaus/BureauDialog';
import { BureauStatusProvider } from '../pages/bureaus/status/BureauStatus';
import { ProjectDialogProvider } from '../pages/projects/ProjectDialog';
import { PaymentsProvider } from '../pages/payments/PaymentDialog';
import { FeesProvider } from '../pages/fees/EngineerFees';
import { MembersManagerProvider } from '../pages/bureaus/MembersManager';
import { FieldsDialogProvider } from '../pages/FieldsDialog';
import { SettingsDialogProvider, useSettingsDialog } from '../pages/SettingsDialog';
import { LetterDialogProvider } from '../pages/letters/LetterDialog';
import { CardDialogProvider } from '../pages/engineers/MembershipCard';
import { ReportViewerProvider } from '../pages/reports/ReportViewer';
import { APP_VERSION } from '../version';
import { AboutUpdate, DownloadDialog, UnsavedUpdateBox, UpdateBar, UpdateStatus, WhatsNewDialog, installUpdate, useJustUpdated, useUpdate, useUpdateChecks } from '../lib/updater';

/** The main window: title bar, ribbon tabs, ribbon, document tabs, the open screens and the status bar. */
export function Shell({ routes }: { routes: RouteObject[] }) {
  return (
    <>
      <DocsProvider>
        <SettingsDialogProvider>
          <FieldsDialogProvider>
          <EngineerDialogProvider>
          <ReportViewerProvider>
          <BureauStatusProvider>
          <PaymentsProvider>
          <ProjectDialogProvider>
          <MembersManagerProvider>
          <BureauDialogProvider>
          <FeesProvider>
          <LetterDialogProvider>
          <CardDialogProvider>
            <Window routes={routes} />
          </CardDialogProvider>
          </LetterDialogProvider>
          </FeesProvider>
          </BureauDialogProvider>
          </MembersManagerProvider>
          </ProjectDialogProvider>
          </PaymentsProvider>
          </BureauStatusProvider>
          </ReportViewerProvider>
          </EngineerDialogProvider>
          </FieldsDialogProvider>
        </SettingsDialogProvider>
      </DocsProvider>
    </>
  );
}

function Window({ routes }: { routes: RouteObject[] }) {
  const { t } = useI18n();
  const { docs, active, open, close, closeMany, pendingClose, cancelClose } = useDocs();
  const tabMenu = useMenu();
  const openSettings = useSettingsDialog();
  const { ribbonCollapsed: collapsed, update, idleLock } = useSettings();
  const { lock } = useAuth();
  useIdleLock(idleLock, lock);
  // No spare dialog window at start (ui/popout.ts): a window stuck while opening froze
  // KEU (Khalat, 2026-12-20). The spare is made after the first dialog closes.
  const [palette, setPalette] = useState(false);
  // App updates (lib/updater.tsx): checks, What's new, Restart now.
  useUpdateChecks();
  const upd = useUpdate();
  const [justUpdated, clearJustUpdated] = useJustUpdated();
  const [whatsNew, setWhatsNew] = useState(false);
  const [unsaved, setUnsaved] = useState<string[] | null>(null);
  const install = () => { void installUpdate().catch(() => { /* the bar stays; Later installs it on close */ }); };
  const restartToUpdate = () => {
    const dirty = docs.filter((d) => d.dirty).map((d) => d.title || t(moduleOf(d.path).label));
    if (dirty.length) setUnsaved(dirty);
    else install();
  };

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const ctrl = e.ctrlKey || e.metaKey;
      if (ctrl && e.key.toLowerCase() === 'k') { e.preventDefault(); setPalette(true); }
      if (ctrl && e.key === 'F1') { e.preventDefault(); toggleRibbon(); }
      if (ctrl && e.key === ',') { e.preventDefault(); openSettings(); }
      if (ctrl && e.key.toLowerCase() === 'w' && !document.querySelector('.overlay')) { e.preventDefault(); close(active); }
      if (ctrl && e.key === 'Tab' && docs.length > 1) {
        e.preventDefault();
        const i = docs.findIndex((d) => d.path === active);
        open(docs[(i + (e.shiftKey ? docs.length - 1 : 1)) % docs.length].path);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  const toggleRibbon = () => update({ ribbonCollapsed: !collapsed });

  const activeDoc = docs.find((d) => d.path === active);
  const docTitle = activeDoc?.title || t(moduleOf(active).label);

  return (
    <div className="win">
      <TitleBar title={docTitle} onSearch={() => setPalette(true)} />
      <RibbonTabs collapsed={collapsed} onToggle={toggleRibbon} />
      <RibbonHost collapsed={collapsed}>
        <ConnectionBar />
        <LicenseBar />
        <UpdateBar onWhatsNew={() => setWhatsNew(true)} onRestart={restartToUpdate} />
        <div className="doctabs" role="tablist" aria-label={t('openTabs')}>
          {docs.map((d) => {
            const title = d.title || t(moduleOf(d.path).label);
            return (
              <div
                key={d.path}
                role="tab"
                tabIndex={0}
                aria-selected={d.path === active}
                className={`dtab ${d.path === active ? 'act' : ''}`}
                onClick={() => open(d.path)}
                onKeyDown={(e) => e.key === 'Enter' && open(d.path)}
                onAuxClick={(e) => e.button === 1 && close(d.path)}
                onContextMenu={(e) => {
                  e.preventDefault();
                  const others = docs.filter((x) => x.path !== '/' && x.path !== d.path).length;
                  tabMenu.open({ x: e.clientX, y: e.clientY, items: [
                    { label: t('closeTab'), icon: 'x', shortcut: 'Ctrl+W', onSelect: () => close(d.path), disabled: d.path === '/' },
                    { label: t('closeOtherTabs'), icon: 'x', onSelect: () => closeMany(d.path), disabled: others === 0 },
                    { label: t('closeAllTabs'), icon: 'x', onSelect: () => closeMany(), disabled: docs.length <= 1 },
                  ] });
                }}
                title={title}
              >
                <Icon name={d.icon} size={15} />
                <span className="label">{d.dirty ? '• ' : ''}{title}</span>
                {d.path !== '/' && (
                  <span
                    className="x"
                    role="button"
                    aria-label={t('closeTab')}
                    onClick={(e) => { e.stopPropagation(); close(d.path); }}
                  >
                    <Icon name="x" size={12} />
                  </span>
                )}
              </div>
            );
          })}
        </div>
        <Menu state={tabMenu.state} onClose={tabMenu.close} />
        <main className="workspace">
          {docs.map((d) => (
            <DocContext.Provider key={d.path} value={{ path: d.path, active: d.path === active }}>
              <div style={{ display: d.path === active ? 'flex' : 'none', flex: 1, minWidth: 0 }}>
                <ScreenCrashGuard><DocRoutes path={d.path} routes={routes} /></ScreenCrashGuard>
              </div>
            </DocContext.Provider>
          ))}
        </main>
      </RibbonHost>
      <StatusBar onUpdate={() => setWhatsNew(true)} />
      {whatsNew && (upd.phase === 'ready' || upd.phase === 'available') && (
        <WhatsNewDialog info={upd.info} onRestart={() => { setWhatsNew(false); restartToUpdate(); }} onClose={() => setWhatsNew(false)} />
      )}
      {justUpdated && <WhatsNewDialog info={justUpdated} after onClose={clearJustUpdated} />}
      {unsaved && <UnsavedUpdateBox forms={unsaved} onUpdate={() => { setUnsaved(null); install(); }} onClose={() => setUnsaved(null)} />}
      <DownloadDialog />
      {palette && <CommandPalette onClose={() => setPalette(false)} />}
      <ShortcutsDialog />
      {pendingClose && (
        <MessageBox kind="warning" title={t('unsavedTitle')} onClose={cancelClose}
          buttons={[{ label: t('discardChanges'), onClick: () => close(pendingClose, true), primary: true }, { label: t('keepEditing'), onClick: cancelClose, focus: true }]}>
          {t('unsavedText')}
        </MessageBox>
      )}
    </div>
  );
}

/** Signs out after `minutes` without a key press or mouse use (shared office PCs). */
function useIdleLock(minutes: number, lock: () => Promise<void>) {
  useEffect(() => {
    if (minutes <= 0) return;
    let last = Date.now();
    const seen = () => { last = Date.now(); };
    const events = ['mousemove', 'mousedown', 'keydown', 'wheel'] as const;
    events.forEach((e) => window.addEventListener(e, seen, { passive: true, capture: true }));
    const timer = window.setInterval(() => {
      if (Date.now() - last > minutes * 60_000) void lock();
    }, 20_000);
    return () => {
      events.forEach((e) => window.removeEventListener(e, seen, { capture: true }));
      window.clearInterval(timer);
    };
  }, [minutes, lock]);
}

/** One tab's screen, routed by the tab's own path (so hidden tabs keep their state). */
function DocRoutes({ path, routes }: { path: string; routes: RouteObject[] }) {
  return useRoutes(routes, { pathname: path, search: '', hash: '', state: null, key: path });
}

function TitleBar({ title, onSearch }: { title: string; onSearch: () => void }) {
  const { t } = useI18n();
  const { user } = useAuth();
  const { name } = useI18n();
  const win = inTauri ? getCurrentWindow() : null;
  const { signOut } = useAuth();
  const openSettings = useSettingsDialog();
  const { lang, setLang } = useI18n();
  const menu = useMenu();
  const [pw, setPw] = useState(false);
  const roleName = name(user?.role ? { name_ku: user.role.name_ku ?? '', name_en: user.role.name_en } : null);

  const userMenu = (e: React.MouseEvent) => {
    const r = (e.currentTarget as HTMLElement).getBoundingClientRect();
    menu.open({
      x: document.documentElement.dir === 'rtl' ? r.right : r.left,
      y: r.bottom + 4,
      head: (
        <span className="row" style={{ gap: 10, padding: '4px 0' }}>
          <Avatar name={user?.name} size={34} />
          <span className="col" style={{ gap: 2, minWidth: 0 }}>
            <b style={{ color: 'var(--text)' }}>{user?.name}</b>
            <span className="muted small ltr" style={{ textAlign: 'start' }}>{user?.email}</span>
            <span className="muted small">{roleName}</span>
          </span>
        </span>
      ),
      items: [
        { label: t('settings'), icon: 'gear', shortcut: 'Ctrl+,', onSelect: () => openSettings() },
        { label: t('pwMenu'), icon: 'key', onSelect: () => setPw(true) },
        { label: t('shortcutsMenu'), icon: 'keyboard', shortcut: 'F1', onSelect: showShortcuts },
        { label: lang === 'ku' ? 'English' : 'کوردی', icon: 'globe', onSelect: () => setLang(lang === 'ku' ? 'en' : 'ku') },
        { separator: true },
        { label: t('signOut'), icon: 'logout', danger: true, onSelect: () => void signOut() },
      ],
    });
  };

  // The title bar follows the language, like a mirrored Windows window: in Kurdish the name is on
  // the right and the window buttons (close outermost) on the left. Its texts keep their own direction.
  return (
    <header className="titlebar" data-tauri-drag-region>
      <span className="brand" data-tauri-drag-region>
        <span className="mark">KEU</span>
        <span dir="auto" data-tauri-drag-region>{title}</span>
      </span>
      <span className="grow row" style={{ justifyContent: 'center' }} data-tauri-drag-region>
        <button type="button" className="cmdbox" dir={document.documentElement.dir} onClick={onSearch}>
          <Icon name="search" />
          <span className="grow">{t('commandSearch')}</span>
          <kbd>Ctrl+K</kbd>
        </button>
      </span>
      <button type="button" className="usermenu-btn" dir={document.documentElement.dir} aria-haspopup="menu" aria-expanded={menu.state !== null} onClick={userMenu} title={user?.email}>
        <Avatar name={user?.name} size={24} />
        <span>{user?.name}</span>
        <span style={{ opacity: 0.75 }}>· {roleName}</span>
        <Icon name="chevd" size={13} />
      </button>
      <Menu state={menu.state} onClose={menu.close} />
      {pw && <PasswordDialog onClose={() => setPw(false)} />}
      <span className="wctls">
        <button type="button" className="wctl" aria-label={t('minimize')} onClick={() => win?.minimize()}>&#8212;</button>
        <button type="button" className="wctl" aria-label={t('maximize')} onClick={() => win?.toggleMaximize()}>&#9633;</button>
        <button type="button" className="wctl close" aria-label={t('closeApp')} onClick={() => win?.close()}>&#10005;</button>
      </span>
    </header>
  );
}

function RibbonTabs({ collapsed, onToggle }: { collapsed: boolean; onToggle: () => void }) {
  const { t, lang, setLang } = useI18n();
  const { can, signOut } = useAuth();
  const { docs, active, open } = useDocs();
  const openSettings = useSettingsDialog();
  const menu = useMenu();
  const [about, setAbout] = useState(false);
  const [importing, setImporting] = useState(false);
  const canImport = can('documents.engineers.upload') || can('documents.bureaus.upload');
  const current = moduleOf(active);
  // Portal requests waiting for staff: a red count on the Portal tab, wherever you are.
  const waiting = usePortalCounts(can('portal.requests')).data?.pending ?? 0;
  // Forms waiting for a KEU number: the same on the Pre-registration tab.
  const forms = useRegCounts(can('registrations.view')).data?.waiting ?? 0;

  const go = (path: string) => {
    // Back to the last tab of that part of the app, or its list.
    const last = [...docs].reverse().find((d) => moduleOf(d.path).path === path);
    open(last?.path ?? path);
  };

  const fileMenu = (e: React.MouseEvent) => {
    const r = (e.currentTarget as HTMLElement).getBoundingClientRect();
    menu.open({
      x: document.documentElement.dir === 'rtl' ? r.right : r.left,
      y: r.bottom + 4,
      items: [
        { label: lang === 'ku' ? 'English' : 'کوردی', icon: 'globe', onSelect: () => setLang(lang === 'ku' ? 'en' : 'ku') },
        { label: t('settings'), icon: 'gear', shortcut: 'Ctrl+,', onSelect: () => openSettings() },
        // The server address is for Super Admin only (Khalat, 2026-12-14).
        ...(can('*') ? [{ label: t('serverSettings'), icon: 'link' as const, tone: 'gray' as const, onSelect: () => openSettings('connection') }] : []),
        { label: collapsed ? t('showRibbon') : t('hideRibbon'), icon: 'menu', shortcut: 'Ctrl+F1', onSelect: onToggle },
        { label: t('shortcutsMenu'), icon: 'keyboard', shortcut: 'F1', onSelect: showShortcuts },
        ...(canImport ? [{ separator: true as const }, { label: t('imTitle'), icon: 'import' as const, onSelect: () => setImporting(true) }] : []),
        { separator: true },
        { label: t('about'), icon: 'alert', tone: 'gray', onSelect: () => setAbout(true) },
        { label: t('signOut'), icon: 'logout', danger: true, onSelect: () => void signOut() },
      ],
    });
  };

  return (
    <nav className="tabs" aria-label={t('mainMenu')}>
      <button type="button" className="filebtn" onClick={fileMenu} aria-haspopup="menu">{t('file')}</button>
      {MODULES.filter((m) => m.permissions.length === 0 || m.permissions.some(can)).map((m) => (
        <button key={m.key} type="button" className={`rtab ${current.key === m.key ? 'on' : ''}`} onClick={() => go(m.path)} aria-current={current.key === m.key || undefined}>
          {t(m.label)}
          {m.key === 'registrations' && forms > 0 && <b className="rtab-badge">{forms > 99 ? '99+' : forms}</b>}
          {m.key === 'portal' && waiting > 0 && <b className="rtab-badge">{waiting > 99 ? '99+' : waiting}</b>}
        </button>
      ))}
      <span className="grow" />
      <button type="button" className="rtab muted small row" style={{ gap: 6 }} onClick={onToggle}>
        <Icon name="chevd" size={14} />
        {collapsed ? t('showRibbon') : t('hideRibbon')}
      </button>
      <Menu state={menu.state} onClose={menu.close} />
      {importing && <ImportFolderDialog onClose={() => setImporting(false)} />}
      {about && (
        <Dialog title={t('appName')} icon="alert" width={420} onClose={() => setAbout(false)}>
          <div className="col" style={{ gap: 6 }}>
            <span className="muted">{t('appAbout')}</span>
            {can('*') && <span className="muted small ltr" style={{ textAlign: 'start' }}>{serverUrl()}</span>}
          </div>
          <AboutUpdate />
          <AboutLicense />
        </Dialog>
      )}
    </nav>
  );
}

function StatusBar({ onUpdate }: { onUpdate: () => void }) {
  const { t, lang, setLang } = useI18n();
  const { can } = useAuth();
  const conn = useConnection();
  const clock = useClock();
  const toast = useToast();
  const online = conn.status === 'ok';
  // Ask the server once a minute too, so the dot is right even when nobody is
  // working (lib/connection.ts tries more often while it is down).
  useEffect(() => {
    const timer = window.setInterval(() => { if (!isOffline()) void checkNow(); }, 60_000);
    const off = onReconnect(() => toast(t('connBack')));
    return () => { window.clearInterval(timer); off(); };
  }, [t, toast]);
  const host = serverUrl().startsWith('/') ? location.host : serverUrl().replace(/^https?:\/\//, '').split('/')[0];
  return (
    <footer className="statusbar">
      <span className="row" style={{ gap: 6 }}>
        <span className={`dot ${online ? '' : 'off'}`} />
        {online ? t('connected') : t('connOfflineSince').replace('{time}', clock(conn.since))}
        {/* The server address is shown to Super Admin only. */}
        {can('*') && <> · <span className="ltr">{host}</span></>}
      </span>
      <span id="status-slot" className="row" style={{ gap: 18 }} />
      <span className="grow" />
      <UpdateStatus onClick={onUpdate} />
      <button type="button" className="muted small" style={{ border: 'none', background: 'none', cursor: 'pointer' }} onClick={() => setLang(lang === 'ku' ? 'en' : 'ku')}>
        {lang === 'ku' ? 'کوردی' : 'English'}
      </button>
      <span className="ltr">v{APP_VERSION}</span>
    </footer>
  );
}
