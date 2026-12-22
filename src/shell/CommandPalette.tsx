import { searchParams } from '../lib/search';
import { useEffect, useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { api, type Page } from '../lib/api';
import { useAuth } from '../lib/auth';
import { useI18n, type Key } from '../lib/i18n';
import { fold } from '../lib/text';
import { recentEngineers } from '../lib/recent';
import type { EngineerRow } from '../lib/types';
import { Icon, type IconName } from '../ui/Icon';
import { Dialog } from '../ui/popups';
import { useDocs } from './docs';
import { useEngineerDialog } from '../pages/engineers/EngineerDialog';
import { useSettingsDialog } from '../pages/SettingsDialog';
import { isQrAddress, qrCodeIn, useQrScan } from '../pages/engineers/qrScan';

type Item = { id: string; icon: IconName; label: string; sub?: string; run: () => void };

const COMMANDS: { label: Key; icon: IconName; path: string; permission?: string; settings?: boolean }[] = [
  { label: 'home', icon: 'home', path: '/' },
  { label: 'engineers', icon: 'users', path: '/engineers', permission: 'engineers.view' },
  { label: 'addEngineer', icon: 'userplus', path: '/engineers/new', permission: 'engineers.create' },
  { label: 'registrations', icon: 'userplus', path: '/registrations', permission: 'registrations.view' },
  { label: 'bureaus', icon: 'building', path: '/bureaus', permission: 'bureaus.view' },
  { label: 'projects', icon: 'project', path: '/projects', permission: 'supervision.view' },
  { label: 'payments', icon: 'money', path: '/payments' },
  { label: 'reports', icon: 'chart', path: '/reports', permission: 'reports.view' },
  { label: 'admin', icon: 'shield', path: '/admin' },
  { label: 'settings', icon: 'gear', path: '/settings' },
];

/** Ctrl+K: jump to a screen or find an engineer by name, KEU number or phone. */
export function CommandPalette({ onClose }: { onClose: () => void }) {
  const { t } = useI18n();
  const { can } = useAuth();
  const { open } = useDocs();
  const openEngineer = useEngineerDialog();
  const openSettings = useSettingsDialog();
  const [q, setQ] = useState('');
  const [debounced, setDebounced] = useState('');
  const [active, setActive] = useState(0);
  // A scanned personal QR code or membership card opens that engineer's profile.
  const scan = useQrScan();
  const scanned = async (text: string) => { if (can('engineers.view') && qrCodeIn(text) && await scan(text)) { onClose(); return true; } return false; };

  useEffect(() => {
    const id = setTimeout(() => setDebounced(q.trim()), 250);
    return () => clearTimeout(id);
  }, [q]);

  const engineers = useQuery({
    queryKey: ['palette', debounced],
    queryFn: () => api.get<Page<EngineerRow>>('/engineers', { ...searchParams(debounced, 'all'), per_page: 8 }),
    enabled: debounced.length >= 2 && can('engineers.view') && !qrCodeIn(debounced),
  });

  const items = useMemo<Item[]>(() => {
    const go = (path: string) => () => {
      onClose();
      if (path === '/engineers/new') openEngineer('new');
      else if (path === '/settings') openSettings();
      else open(path);
    };
    const edit = (id: number) => () => { onClose(); openEngineer(id); };
    const needle = fold(q);
    const commands = COMMANDS.filter((c) => !c.permission || can(c.permission))
      .filter((c) => needle === '' || fold(t(c.label)).includes(needle))
      .map((c) => ({ id: c.path, icon: c.icon, label: t(c.label), sub: t('goTo'), run: go(c.path) }));
    const found = debounced.length >= 2 ? (engineers.data?.data ?? []) : needle === '' ? recentEngineers() : [];
    const people = found.map((e) => ({
      id: 'e' + e.id, icon: (debounced.length >= 2 ? 'user' : 'clock') as IconName, label: e.full_name,
      sub: debounced.length >= 2 ? `KEU ${e.keu_id}` : `${t('recent')} · KEU ${e.keu_id}`, run: edit(e.id),
    }));
    return [...people, ...commands];
  }, [q, engineers.data, can, t, open, onClose, openEngineer, openSettings]);

  useEffect(() => setActive(0), [items.length, debounced]);

  return (
    <Dialog title={t('commandSearch')} icon="search" width={560} onClose={onClose}>
      <div className="search">
        <Icon name="search" />
        <input
          className="input"
          style={{ height: 40, fontSize: 14 }}
          value={q}
          placeholder={t('commandSearch')}
          aria-label={t('commandSearch')}
          onChange={(e) => { setQ(e.target.value); if (isQrAddress(e.target.value)) void scanned(e.target.value); }}
          onKeyDown={(e) => {
            if (e.key === 'ArrowDown') { e.preventDefault(); setActive((a) => Math.min(items.length - 1, a + 1)); }
            if (e.key === 'ArrowUp') { e.preventDefault(); setActive((a) => Math.max(0, a - 1)); }
            if (e.key === 'Enter') {
              e.preventDefault();
              if (qrCodeIn(q)) void scanned(q).then((done) => { if (!done) items[active]?.run(); });
              else items[active]?.run();
            }
          }}
        />
      </div>
      <div role="listbox" style={{ marginTop: 10, maxHeight: 360, overflow: 'auto' }}>
        {engineers.isFetching && <div className="muted small" style={{ padding: 8 }}>{t('loading')}</div>}
        {items.map((item, i) => (
          <button
            key={item.id}
            type="button"
            role="option"
            aria-selected={i === active}
            className="mi"
            style={i === active ? { background: 'var(--accent-soft)' } : undefined}
            onMouseEnter={() => setActive(i)}
            onClick={item.run}
          >
            <Icon name={item.icon} className="c-blue" />
            <span className="grow">{item.label}</span>
            {item.sub && <span className="muted small ltr">{item.sub}</span>}
          </button>
        ))}
      </div>
    </Dialog>
  );
}
