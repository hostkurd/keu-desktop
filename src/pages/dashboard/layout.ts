import { useEffect, useRef, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { api, type Single } from '../../lib/api';
import type { IconName } from '../../ui/Icon';
import type { DashKey } from './text';

/**
 * The home screen's widgets and each person's own layout (Khalat, 2026-12-15):
 * which are shown, collapsed, shown as a table, their order and width. Never
 * global. Hidden and collapsed widgets are not asked from the server.
 */
export type WidgetId =
  | 'tiles' | 'regs' | 'rank' | 'field' | 'workGender' | 'age'
  | 'bureauType' | 'bureauStatus' | 'bureauFields' | 'bureauBranch'
  | 'owing' | 'attention' | 'activity';

export type WidgetGroup = 'general' | 'engineers' | 'bureaus';

/** Width in columns of a 12-column grid. */
export type Cols = 3 | 4 | 6 | 8 | 12;
export const WIDTHS: Cols[] = [3, 4, 6, 8, 12];

export type WidgetDef = {
  id: WidgetId; group: WidgetGroup; title: DashKey; icon: IconName; tone: 'blue' | 'violet' | 'amber' | 'red' | 'gray';
  cols: Cols; hidden?: boolean; fixedWidth?: boolean; slow?: boolean; table?: boolean;
};

export const WIDGETS: WidgetDef[] = [
  { id: 'tiles', group: 'general', title: 'wTiles', icon: 'grid', tone: 'blue', cols: 12, fixedWidth: true },
  { id: 'regs', group: 'engineers', title: 'newRegs', icon: 'chart', tone: 'blue', cols: 8, table: true },
  { id: 'rank', group: 'engineers', title: 'byRank', icon: 'star', tone: 'blue', cols: 4, table: true },
  { id: 'field', group: 'engineers', title: 'byField', icon: 'grad', tone: 'blue', cols: 4, table: true },
  { id: 'workGender', group: 'engineers', title: 'workGender', icon: 'pie', tone: 'blue', cols: 4, table: true },
  { id: 'age', group: 'engineers', title: 'byAge', icon: 'calendar', tone: 'blue', cols: 4, table: true },
  { id: 'bureauType', group: 'bureaus', title: 'bureauTypes', icon: 'pie', tone: 'violet', cols: 3, table: true },
  { id: 'bureauStatus', group: 'bureaus', title: 'bureauStatus', icon: 'shield', tone: 'violet', cols: 3, table: true },
  { id: 'bureauFields', group: 'bureaus', title: 'bureauFields', icon: 'grid', tone: 'violet', cols: 3, table: true },
  { id: 'bureauBranch', group: 'bureaus', title: 'bureauBranch', icon: 'home', tone: 'violet', cols: 3, table: true },
  { id: 'owing', group: 'engineers', title: 'owingTitle', icon: 'money', tone: 'red', cols: 4, hidden: true, slow: true },
  { id: 'attention', group: 'general', title: 'attention', icon: 'alert', tone: 'amber', cols: 6 },
  { id: 'activity', group: 'general', title: 'activity', icon: 'clock', tone: 'gray', cols: 6 },
];
export const WIDGET = Object.fromEntries(WIDGETS.map((w) => [w.id, w])) as Record<WidgetId, WidgetDef>;

export type DashLayout = {
  order: WidgetId[];
  hidden: WidgetId[];
  collapsed: WidgetId[];
  table: WidgetId[];
  cols: Partial<Record<WidgetId, Cols>>;
  branch: number | null;
};

export const DEFAULT_LAYOUT: DashLayout = {
  order: WIDGETS.map((w) => w.id),
  hidden: WIDGETS.filter((w) => w.hidden).map((w) => w.id),
  collapsed: [],
  table: [],
  cols: {},
  branch: null,
};

/** A saved layout, with widgets added in a later version put at the end (hidden ones stay hidden). */
function clean(saved: Partial<DashLayout> | null): DashLayout {
  if (!saved || !Array.isArray(saved.order)) return DEFAULT_LAYOUT;
  const known = new Set(WIDGETS.map((w) => w.id));
  const order = saved.order.filter((id) => known.has(id));
  const added = WIDGETS.filter((w) => !order.includes(w.id));
  return {
    order: [...order, ...added.map((w) => w.id)],
    hidden: [...(saved.hidden ?? []).filter((id) => known.has(id)), ...added.filter((w) => w.hidden).map((w) => w.id)],
    collapsed: (saved.collapsed ?? []).filter((id) => known.has(id)),
    table: (saved.table ?? []).filter((id) => known.has(id)),
    cols: saved.cols ?? {},
    branch: saved.branch ?? null,
  };
}

const key = (userId: number | undefined) => `keu.dashboard.${userId ?? 0}`;

/**
 * This person's layout, saved on the server per user (Khalat, 2026-12-15) so
 * it follows them to any computer. A copy on this computer draws the screen at
 * once while the server's copy loads; changes are sent half a second later.
 */
export function useDashLayout(userId: number | undefined) {
  const [layout, setLayoutState] = useState<DashLayout>(() => {
    try { return clean(JSON.parse(localStorage.getItem(key(userId)) ?? 'null')); } catch { return DEFAULT_LAYOUT; }
  });
  const touched = useRef(false);
  const saved = useQuery({
    queryKey: ['dashboard-layout', userId],
    queryFn: () => api.get<Single<{ layout: Partial<DashLayout> | null }>>('/dashboard/layout').then((r) => r.data.layout),
    enabled: userId !== undefined,
    staleTime: Infinity,
  });
  // The server's copy wins, unless the person already changed something meanwhile.
  useEffect(() => {
    if (saved.isSuccess && !touched.current) setLayoutState(clean(saved.data));
  }, [saved.isSuccess, saved.data]);
  useEffect(() => { localStorage.setItem(key(userId), JSON.stringify(layout)); }, [layout, userId]);
  useEffect(() => {
    if (!touched.current) return;
    const id = setTimeout(() => {
      const same = JSON.stringify(layout) === JSON.stringify(DEFAULT_LAYOUT);
      void api.put('/dashboard/layout', { layout: same ? null : layout }).catch(() => { /* kept on this computer; sent again with the next change */ });
    }, 500);
    return () => clearTimeout(id);
  }, [layout]);

  const setLayout = (change: (l: DashLayout) => DashLayout) => { touched.current = true; setLayoutState(change); };
  const toggle = (list: 'hidden' | 'collapsed' | 'table') => (id: WidgetId, on?: boolean) =>
    setLayout((l) => {
      const has = l[list].includes(id);
      const want = on ?? !has;
      return want === has ? l : { ...l, [list]: want ? [...l[list], id] : l[list].filter((x) => x !== id) };
    });

  return {
    layout,
    setHidden: toggle('hidden'),
    setCollapsed: toggle('collapsed'),
    setTable: toggle('table'),
    colsOf: (id: WidgetId): Cols => layout.cols[id] ?? WIDGET[id].cols,
    setCols: (id: WidgetId, cols: Cols) => setLayout((l) => ({ ...l, cols: { ...l.cols, [id]: cols } })),
    setBranch: (branch: number | null) => setLayout((l) => ({ ...l, branch })),
    /** Put `id` just before `before` (or at the end). */
    move: (id: WidgetId, before: WidgetId | null) => setLayout((l) => {
      if (id === before) return l;
      const order = l.order.filter((x) => x !== id);
      const at = before ? order.indexOf(before) : order.length;
      order.splice(at < 0 ? order.length : at, 0, id);
      return { ...l, order };
    }),
    /** One step up or down among the shown widgets. */
    step: (id: WidgetId, dir: -1 | 1) => setLayout((l) => {
      const shown = l.order.filter((x) => !l.hidden.includes(x));
      const i = shown.indexOf(id);
      const other = shown[i + dir];
      if (!other) return l;
      const order = [...l.order];
      const a = order.indexOf(id), b = order.indexOf(other);
      [order[a], order[b]] = [order[b], order[a]];
      return { ...l, order };
    }),
    reset: () => setLayout(() => DEFAULT_LAYOUT),
  };
}
