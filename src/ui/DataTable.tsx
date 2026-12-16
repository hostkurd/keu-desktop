import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { useI18n } from '../lib/i18n';
import { Button, Checkbox, Spinner } from './controls';
import { Icon } from './Icon';
import { Dialog, Menu, useMenu, type MenuItem } from './popups';

export type Column<T> = {
  key: string;
  label: ReactNode;
  /** Width as a CSS length, e.g. '12%' or '90px'. */
  width?: string;
  /** The API sort name; the column header sorts when set. */
  sort?: string;
  ltr?: boolean;
  bold?: boolean;
  render: (row: T) => ReactNode;
  /**
   * The cell as plain text or a number: used to group rows, for totals, and
   * for Excel and PDF. A column without it can't be grouped or exported.
   */
  text?: (row: T) => string | number | null | undefined;
  /** The column's name where the label is not plain text (column chooser, group panel, exports). */
  name?: string;
  /** Rows can be grouped by this column (any column with text can, unless this is false). */
  groupable?: boolean;
  /** Hidden until turned on in the column chooser. */
  hidden?: boolean;
  /** Show a total of this column under the table and on each group row. */
  sum?: (row: T) => number;
};

/** What the person changed in a list's columns, kept on this computer per list. */
export type GridLayout = {
  /** Shown columns in order; null = the list's default. */
  order: string[] | null;
  /** Column widths the person dragged, in pixels. */
  widths: Record<string, number>;
  /** Group by these columns, outermost first. */
  group: string[];
};
const EMPTY: GridLayout = { order: null, widths: {}, group: [] };

export type Grid<T> = {
  key: string;
  all: Column<T>[];
  /** The shown columns, in their order. */
  columns: Column<T>[];
  layout: GridLayout;
  setLayout: (next: GridLayout) => void;
  /** Grouping is on: the page should load every row, not one page. */
  grouped: boolean;
  reset: () => void;
};

/**
 * The column layout of a list (shown columns, order, widths, grouping),
 * remembered on this computer under `keu.grid.<key>`.
 */
export function useGrid<T>(key: string, all: Column<T>[]): Grid<T> {
  const storageKey = `keu.grid.${key}`;
  const [layout, setState] = useState<GridLayout>(() => {
    try { return { ...EMPTY, ...(JSON.parse(localStorage.getItem(storageKey) ?? 'null') as Partial<GridLayout> | null ?? {}) }; } catch { return EMPTY; }
  });
  const setLayout = useCallback((next: GridLayout) => {
    setState(next);
    localStorage.setItem(storageKey, JSON.stringify(next));
  }, [storageKey]);
  const byKey = new Map(all.map((c) => [c.key, c]));
  const order = layout.order?.filter((k) => byKey.has(k)) ?? all.filter((c) => !c.hidden).map((c) => c.key);
  const group = layout.group.filter((k) => canGroup(byKey.get(k)));
  // A grouped column leaves the table (its value is on the group row), as in Windows grids.
  const columns = order.filter((k) => !group.includes(k)).map((k) => byKey.get(k)!);
  return {
    key, all, layout: { ...layout, group }, setLayout, grouped: group.length > 0,
    columns: columns.length ? columns : all.slice(0, 1),
    reset: () => { setState(EMPTY); localStorage.removeItem(storageKey); },
  };
}

/** A column rows can be grouped by. */
export const canGroup = <T,>(c: Column<T> | undefined): boolean => !!c?.text && c.groupable !== false;

/** Plain text of a column header. */
export const columnName = <T,>(c: Column<T>): string => c.name ?? (typeof c.label === 'string' ? c.label : c.key);

/** Group value of a row: empty values share one group. */
const groupValue = <T,>(c: Column<T>, row: T): string => {
  const v = c.text?.(row);
  return v === null || v === undefined || v === '' ? '' : String(v);
};
const collator = new Intl.Collator(['ckb', 'ar', 'en'], { numeric: true, sensitivity: 'base' });

export type GroupNode<T> = { path: string; column: Column<T>; value: string; rows: T[]; children: GroupNode<T>[] | null };

/** Rows split into groups by the given columns (empty value last, the rest in order). */
export function groupRows<T>(rows: T[], by: Column<T>[], parent = ''): GroupNode<T>[] {
  if (by.length === 0) return [];
  const [c, ...rest] = by;
  const map = new Map<string, T[]>();
  for (const r of rows) {
    const v = groupValue(c, r);
    const list = map.get(v);
    if (list) list.push(r); else map.set(v, [r]);
  }
  return [...map.entries()]
    .sort(([a], [b]) => (a === '' ? 1 : b === '' ? -1 : collator.compare(a, b)))
    .map(([value, list]) => {
      const path = `${parent}/${c.key}=${value}`;
      return { path, column: c, value, rows: list, children: rest.length ? groupRows(list, rest, path) : null };
    });
}

type Props<T> = {
  columns: Column<T>[];
  rows: T[];
  rowKey: (row: T) => number | string;
  selected?: number | string | null;
  onSelect?: (row: T) => void;
  /** Extra class names for a row (e.g. 'exact'). */
  rowClass?: (row: T) => string | undefined;
  /** Double click or Enter. */
  onOpen?: (row: T) => void;
  onContextMenu?: (row: T, x: number, y: number) => void;
  /** Current sort, e.g. '-keu_id'. */
  sort?: string;
  onSort?: (sort: string) => void;
  loading?: boolean;
  empty?: ReactNode;
  dim?: (row: T) => boolean;
  label?: string;
  /** Keep the given column widths: long cells are cut with … instead of widening the table. */
  fixed?: boolean;
  /**
   * The list's column layout (useGrid): turns on the group panel, the header
   * menu, column chooser, dragging column widths and the totals row. Its
   * shown columns are used instead of `columns`.
   */
  grid?: Grid<T>;
  /** Totals row: how many rows the whole list has (when only one page is loaded). */
  total?: number;
};

/** Rows drawn per group at first; "Show all" draws the rest. */
const GROUP_CHUNK = 300;

/**
 * The data grid of list screens: a real table, one selected row, arrow keys
 * to move, Enter or double click to open, the context-menu key or a right
 * click for the row's menu, click a header to sort. With `grid`: drag a
 * header to the group panel to group rows, right-click a header for sort,
 * group, hide and the column chooser, drag a header edge to resize.
 */
export function DataTable<T>({ columns: given, rows, rowKey, selected, onSelect, onOpen, onContextMenu, sort, onSort, loading, empty, dim, rowClass, label, fixed, grid, total }: Props<T>) {
  const { lang, number } = useI18n();
  const w = (ku: string, en: string) => (lang === 'en' ? en : ku);
  const tableRef = useRef<HTMLTableElement>(null);
  const menu = useMenu();
  const columns = grid ? grid.columns : given;
  const L = grid?.layout;
  const groupCols = useMemo(() => (grid ? grid.layout.group.map((k) => grid.all.find((c) => c.key === k)!).filter(Boolean) : []), [grid]);
  const tree = useMemo(() => groupRows(rows, groupCols), [rows, groupCols]);
  const [collapsed, setCollapsed] = useState<Set<string>>(new Set());
  const [opened, setOpened] = useState<Set<string>>(new Set());
  const [expandAll, setExpandAll] = useState(true);
  const [chooser, setChooser] = useState(false);
  const [drag, setDrag] = useState<{ key: string; x: number; y: number; over: 'panel' | string | null } | null>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const dragged = useRef(false);
  const sums = columns.some((c) => c.sum);
  // Percent widths of the shown columns add up to 100%, whatever columns are turned on.
  const pct = columns.reduce((n, c) => n + (!L?.widths[c.key] && c.width?.endsWith('%') ? parseFloat(c.width) : 0), 0);
  const widthOf = (c: Column<T>) => {
    if (L?.widths[c.key]) return `${L.widths[c.key]}px`;
    if (grid && pct > 100 && c.width?.endsWith('%')) return `${((parseFloat(c.width) / pct) * 100).toFixed(2)}%`;
    return c.width;
  };

  // Big lists start with their groups closed.
  const groupKey = groupCols.map((c) => c.key).join(',');
  useEffect(() => { setCollapsed(new Set()); setOpened(new Set()); setExpandAll(rows.length <= 1000); }, [groupKey]); // eslint-disable-line react-hooks/exhaustive-deps
  const isOpen = (path: string) => (expandAll ? !collapsed.has(path) : collapsed.has(path));
  const toggle = (path: string) => setCollapsed((s) => { const n = new Set(s); if (n.has(path)) n.delete(path); else n.add(path); return n; });
  const setAll = (open: boolean) => { setExpandAll(open); setCollapsed(new Set()); };

  // The rows in screen order (closed groups hide theirs): arrow keys move through these.
  const visible = useMemo(() => {
    if (!groupCols.length) return rows;
    const out: T[] = [];
    const walk = (nodes: GroupNode<T>[]) => {
      for (const n of nodes) {
        if (!isOpen(n.path)) continue;
        if (n.children) walk(n.children);
        else out.push(...(opened.has(n.path) ? n.rows : n.rows.slice(0, GROUP_CHUNK)));
      }
    };
    walk(tree);
    return out;
  }, [rows, tree, groupCols.length, collapsed, expandAll, opened]); // eslint-disable-line react-hooks/exhaustive-deps
  const index = visible.findIndex((r) => rowKey(r) === selected);

  // Keep the selected row in sight; in grouped lists only after the person moved (not the first row picked on load).
  const moved = useRef(false);
  useEffect(() => {
    if (groupCols.length && !moved.current) return;
    tableRef.current?.querySelector('tr.sel')?.scrollIntoView({ block: 'nearest' });
  }, [selected]); // eslint-disable-line react-hooks/exhaustive-deps

  const onKeyDown = (e: React.KeyboardEvent) => {
    if (visible.length === 0) return;
    moved.current = true;
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      const next = index < 0 ? 0 : Math.max(0, Math.min(visible.length - 1, index + (e.key === 'ArrowDown' ? 1 : -1)));
      onSelect?.(visible[next]);
    } else if (e.key === 'Home' || e.key === 'End') {
      e.preventDefault();
      onSelect?.(visible[e.key === 'Home' ? 0 : visible.length - 1]);
    } else if (e.key === 'Enter' && index >= 0) {
      e.preventDefault();
      onOpen?.(visible[index]);
    } else if ((e.key === 'ContextMenu' || (e.shiftKey && e.key === 'F10')) && index >= 0) {
      e.preventDefault();
      const tr = tableRef.current?.querySelector('tr.sel');
      const r = tr?.getBoundingClientRect();
      if (r) onContextMenu?.(visible[index], document.documentElement.dir === 'rtl' ? r.right - 120 : r.left + 120, r.top + r.height);
    }
  };

  /* ---- layout changes ---- */
  const shownKeys = () => grid!.layout.order ?? grid!.all.filter((c) => !c.hidden).map((c) => c.key);
  const groupBy = (key: string) => grid && L && !L.group.includes(key) && grid.setLayout({ ...L, group: [...L.group, key].slice(-3) });
  const ungroup = (key: string) => grid && L && grid.setLayout({ ...L, group: L.group.filter((k) => k !== key) });
  const hide = (key: string) => grid && L && grid.setLayout({ ...L, order: shownKeys().filter((k) => k !== key) });

  const headerMenu = (c: Column<T>, x: number, y: number) => {
    const items: MenuItem[] = [];
    if (c.sort && onSort) {
      items.push({ label: w('ڕیزکردنی بەرەوژوور', 'Sort ascending'), icon: 'chevd', tone: 'blue', onSelect: () => onSort(c.sort!) });
      items.push({ label: w('ڕیزکردنی بەرەوخوار', 'Sort descending'), icon: 'chevd', tone: 'blue', onSelect: () => onSort('-' + c.sort) });
      items.push({ separator: true });
    }
    if (grid && L) {
      if (canGroup(c)) items.push({ label: w('گرووپکردن بەم ستوونە', 'Group by this column'), icon: 'group', tone: 'violet', onSelect: () => groupBy(c.key) });
      if (L.group.length) {
        items.push({ label: w('هەمووی بکەرەوە', 'Expand all'), icon: 'plus', tone: 'gray', onSelect: () => setAll(true) });
        items.push({ label: w('هەمووی دابخە', 'Collapse all'), icon: 'chevd', tone: 'gray', onSelect: () => setAll(false) });
        items.push({ label: w('لابردنی گرووپکردن', 'Clear grouping'), icon: 'x', tone: 'gray', onSelect: () => grid.setLayout({ ...L, group: [] }) });
      }
      items.push({ separator: true });
      items.push({ label: w('شاردنەوەی ئەم ستوونە', 'Hide this column'), icon: 'eye', tone: 'gray', disabled: columns.length <= 1, onSelect: () => hide(c.key) });
      if (L.widths[c.key]) items.push({ label: w('پانی بنەڕەتی', 'Default width'), icon: 'columns', tone: 'gray', onSelect: () => { const { [c.key]: _, ...rest } = L.widths; grid.setLayout({ ...L, widths: rest }); } });
      items.push({ label: w('هەڵبژاردنی ستوونەکان…', 'Column chooser…'), icon: 'columns', tone: 'blue', onSelect: () => setChooser(true) });
      items.push({ label: w('ڕێکخستنی بنەڕەتی', 'Reset layout'), icon: 'undo', tone: 'gray', onSelect: () => grid.reset() });
    }
    if (items.length && 'separator' in items[items.length - 1]) items.pop();
    if (items.length) menu.open({ x, y, head: columnName(c), items });
  };

  /* ---- resizing a column by its edge ---- */
  const startResize = (e: React.MouseEvent, c: Column<T>) => {
    if (!grid || !L) return;
    e.preventDefault();
    e.stopPropagation();
    const th = (e.currentTarget as HTMLElement).parentElement!;
    const start = th.getBoundingClientRect().width;
    const x0 = e.clientX;
    const rtl = document.documentElement.dir === 'rtl';
    const win = th.ownerDocument.defaultView ?? window;
    let width = start;
    const move = (ev: MouseEvent) => {
      width = Math.max(48, Math.round(start + (rtl ? x0 - ev.clientX : ev.clientX - x0)));
      th.style.width = `${width}px`;
    };
    const up = () => {
      win.removeEventListener('mousemove', move);
      win.removeEventListener('mouseup', up);
      grid.setLayout({ ...grid.layout, widths: { ...grid.layout.widths, [c.key]: width } });
    };
    win.addEventListener('mousemove', move);
    win.addEventListener('mouseup', up);
  };

  /*
   * Dragging a header (pointer events, not HTML drag and drop, which the
   * Windows WebView does not always deliver): drop it on the group panel to
   * group by it, or on another header to move the column there.
   */
  const startDrag = (e: React.MouseEvent, c: Column<T>) => {
    if (!grid || e.button !== 0) return;
    const doc = (e.currentTarget as HTMLElement).ownerDocument;
    const win = doc.defaultView ?? window;
    const x0 = e.clientX;
    const y0 = e.clientY;
    let on = false;
    dragged.current = false;
    const where = (x: number, y: number): 'panel' | string | null => {
      const el = doc.elementFromPoint(x, y);
      if (el && panelRef.current?.contains(el)) return canGroup(c) ? 'panel' : null;
      const th = el?.closest('th[data-col]') as HTMLElement | null;
      return th && th.dataset.col !== c.key ? th.dataset.col! : null;
    };
    const move = (ev: MouseEvent) => {
      if (!on && Math.abs(ev.clientX - x0) + Math.abs(ev.clientY - y0) < 6) return;
      on = true;
      dragged.current = true;
      setDrag({ key: c.key, x: ev.clientX, y: ev.clientY, over: where(ev.clientX, ev.clientY) });
    };
    const up = (ev: MouseEvent) => {
      win.removeEventListener('mousemove', move);
      win.removeEventListener('mouseup', up);
      setDrag(null);
      if (!on) return;
      const target = where(ev.clientX, ev.clientY);
      if (target === 'panel') groupBy(c.key);
      else if (target && L) {
        const keys = shownKeys().filter((k) => k !== c.key);
        keys.splice(keys.indexOf(target), 0, c.key);
        grid.setLayout({ ...L, order: keys });
      }
      // The click that ends a drag must not sort.
      win.setTimeout(() => { dragged.current = false; }, 0);
    };
    win.addEventListener('mousemove', move);
    win.addEventListener('mouseup', up);
  };

  const header = (c: Column<T>) => {
    if (!c.sort || !onSort) return c.label;
    const active = sort === c.sort || sort === '-' + c.sort;
    const desc = sort === '-' + c.sort;
    return (
      <>
        {c.label} {active && <span style={{ color: 'var(--accent)' }}>{desc ? '▼' : '▲'}</span>}
      </>
    );
  };

  const total$ = (c: Column<T>, list: T[]) => list.reduce((n, r) => n + (c.sum!(r) || 0), 0);

  const row = (r: T) => {
    const key = rowKey(r);
    const cls = [key === selected ? 'sel' : '', dim?.(r) ? 'dim' : '', rowClass?.(r) ?? ''].filter(Boolean).join(' ');
    return (
      <tr
        key={key}
        className={cls || undefined}
        aria-selected={key === selected}
        onMouseDown={() => onSelect?.(r)}
        onDoubleClick={() => onOpen?.(r)}
        onContextMenu={(e) => {
          if (!onContextMenu) return;
          e.preventDefault();
          onSelect?.(r);
          onContextMenu(r, e.clientX, e.clientY);
        }}
      >
        {columns.map((c) => (
          <td key={c.key} className={c.ltr ? 'ltr' : undefined} style={{ fontWeight: c.bold ? 600 : undefined, textAlign: c.ltr ? 'end' : undefined }}>
            {c.render(r)}
          </td>
        ))}
      </tr>
    );
  };

  const groups = (nodes: GroupNode<T>[], depth: number): ReactNode[] => nodes.flatMap((n) => {
    const open = isOpen(n.path);
    const out: ReactNode[] = [
      <tr key={'g' + n.path} className="grp" onClick={() => toggle(n.path)}>
        <td colSpan={columns.length}>
          <span className="grp-in" style={{ paddingInlineStart: depth * 22 }}>
            <span className={open ? 'grp-chev open' : 'grp-chev'}><Icon name="chevd" size={13} /></span>
            <span className="muted">{columnName(n.column)}:</span>
            <b>{n.value || w('(بەتاڵ)', '(empty)')}</b>
            <span className="grp-n">{number(n.rows.length)}</span>
            {columns.filter((c) => c.sum).map((c) => (
              <span key={c.key} className="grp-sum muted">{columnName(c)}: <b className="ltr">{number(total$(c, n.rows))}</b></span>
            ))}
          </span>
        </td>
      </tr>,
    ];
    if (!open) return out;
    if (n.children) return [...out, ...groups(n.children, depth + 1)];
    const shown = opened.has(n.path) ? n.rows : n.rows.slice(0, GROUP_CHUNK);
    out.push(...shown.map(row));
    if (shown.length < n.rows.length) {
      out.push(
        <tr key={'m' + n.path} className="grp-more">
          <td colSpan={columns.length}>
            <button type="button" onClick={() => setOpened((s) => new Set(s).add(n.path))}>
              {w('پیشاندانی هەموو', 'Show all')} ({number(n.rows.length)})
            </button>
          </td>
        </tr>,
      );
    }
    return out;
  });

  const tableClass = ['grid', fixed || grid ? 'fixed' : ''].filter(Boolean).join(' ');

  return (
    <div className="grid-box">
      {grid && L && (
        <div
          ref={panelRef}
          className={drag?.over === 'panel' ? 'grp-panel over' : drag && canGroup(grid.all.find((x) => x.key === drag.key)) ? 'grp-panel ready' : 'grp-panel'}
        >
          <Icon name="group" size={15} className="c-violet" />
          {L.group.length === 0 ? (
            <span className="muted small">{w('سەری ستوونێک ڕابکێشە بۆ ئێرە بۆ گرووپکردن بەو ستوونە', 'Drag a column header here to group by that column')}</span>
          ) : (
            <>
              {L.group.map((k, i) => {
                const c = grid.all.find((x) => x.key === k)!;
                return (
                  <span key={k} className="row" style={{ gap: 4 }}>
                    {i > 0 && <Icon name={document.documentElement.dir === 'rtl' ? 'chevl' : 'chevr'} size={12} className="muted" />}
                    <button type="button" className="grp-chip" title={w('لابردن', 'Remove')} onClick={() => ungroup(k)}>
                      {columnName(c)} <Icon name="x" size={11} />
                    </button>
                  </span>
                );
              })}
              <span className="grow" />
              <button type="button" className="grp-link" onClick={() => setAll(true)}>{w('هەمووی بکەرەوە', 'Expand all')}</button>
              <button type="button" className="grp-link" onClick={() => setAll(false)}>{w('هەمووی دابخە', 'Collapse all')}</button>
            </>
          )}
          {L.group.length === 0 && <span className="grow" />}
          <button type="button" className="grp-link" title={w('هەڵبژاردنی ستوونەکان', 'Column chooser')} onClick={() => setChooser(true)}>
            <Icon name="columns" size={14} /> {w('ستوونەکان', 'Columns')}
          </button>
        </div>
      )}
      <div className="grid-wrap">
        <table ref={tableRef} className={tableClass} tabIndex={0} aria-label={label} onKeyDown={onKeyDown}>
          <thead>
            <tr>
              {columns.map((c) => (
                <th
                  key={c.key}
                  scope="col"
                  style={{ width: widthOf(c) }}
                  data-col={c.key}
                  className={[c.sort && onSort ? 'sortable' : '', grid ? 'movable' : '', drag?.key === c.key ? 'dragging' : '', drag?.over === c.key ? 'drop-before' : ''].filter(Boolean).join(' ') || undefined}
                  aria-sort={sort === c.sort ? 'ascending' : sort === '-' + c.sort ? 'descending' : undefined}
                  onMouseDown={(e) => startDrag(e, c)}
                  onClick={() => !dragged.current && c.sort && onSort?.(sort === '-' + c.sort ? c.sort : '-' + c.sort)}
                  onContextMenu={(e) => { if (!grid && !(c.sort && onSort)) return; e.preventDefault(); headerMenu(c, e.clientX, e.clientY); }}
                >
                  {header(c)}
                  {grid && <span className="col-resize" onMouseDown={(e) => { e.stopPropagation(); startResize(e, c); }} onClick={(e) => e.stopPropagation()} onDoubleClick={(e) => { e.stopPropagation(); const { [c.key]: _, ...rest } = grid.layout.widths; grid.setLayout({ ...grid.layout, widths: rest }); }} />}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {groupCols.length ? groups(tree, 0) : rows.map(row)}
          </tbody>
          {grid && rows.length > 0 && (
            <tfoot>
              <tr>
                {columns.map((c, i) => (
                  <td key={c.key} className={c.sum ? 'ltr' : undefined} style={{ textAlign: c.sum ? 'end' : undefined }}>
                    {i === 0 ? <span>{w('کۆ', 'Total')}: <b>{number(total ?? rows.length)}</b></span> : c.sum ? <b>{number(total$(c, rows))}</b> : null}
                  </td>
                ))}
              </tr>
            </tfoot>
          )}
        </table>
        {!loading && rows.length === 0 && <div className="empty">{empty}</div>}
        {loading && <div className="grid-loading"><Spinner size={24} /></div>}
      </div>
      {sums && total !== undefined && total > rows.length && !grid?.grouped && (
        <div className="grid-note muted small">{w('کۆی ژمارەکان تەنها بۆ ئەم پەڕەیەیە', 'Totals are for this page only')}</div>
      )}
      {drag && (
        <div className="col-ghost" style={{ left: drag.x + 12, top: drag.y + 10 }}>
          <Icon name={drag.over === 'panel' ? 'group' : 'columns'} size={13} />
          {columnName(grid!.all.find((x) => x.key === drag.key)!)}
        </div>
      )}
      <Menu state={menu.state} onClose={menu.close} />
      {chooser && grid && <ColumnChooser grid={grid} onClose={() => setChooser(false)} />}
    </div>
  );
}

/** Pick the shown columns and their order. */
function ColumnChooser<T>({ grid, onClose }: { grid: Grid<T>; onClose: () => void }) {
  const { lang } = useI18n();
  const w = (ku: string, en: string) => (lang === 'en' ? en : ku);
  const start = grid.layout.order ?? grid.all.filter((c) => !c.hidden).map((c) => c.key);
  // Every column: the shown ones first in their order, then the rest.
  const [list, setList] = useState(() => [...start, ...grid.all.map((c) => c.key).filter((k) => !start.includes(k))]);
  const [shown, setShown] = useState(() => new Set(start));
  const [at, setAt] = useState<string | null>(list[0] ?? null);
  const byKey = new Map(grid.all.map((c) => [c.key, c]));
  const move = (d: -1 | 1) => {
    if (!at) return;
    const i = list.indexOf(at);
    const j = i + d;
    if (j < 0 || j >= list.length) return;
    const next = [...list];
    [next[i], next[j]] = [next[j], next[i]];
    setList(next);
  };
  const save = () => { grid.setLayout({ ...grid.layout, order: list.filter((k) => shown.has(k)) }); onClose(); };
  return (
    <Dialog title={w('هەڵبژاردنی ستوونەکان', 'Column chooser')} icon="columns" width={420} onClose={onClose}
      footer={<><Button onClick={() => { setList(grid.all.map((c) => c.key)); setShown(new Set(grid.all.filter((c) => !c.hidden).map((c) => c.key))); }}>{w('بنەڕەتی', 'Default')}</Button><span className="grow" /><Button onClick={onClose}>{w('پاشگەزبوونەوە', 'Cancel')}</Button><Button variant="primary" disabled={shown.size === 0} onClick={save}>{w('باشە', 'OK')}</Button></>}>
      <p className="muted small" style={{ margin: '0 0 8px' }}>{w('ستوونەکانی لیست دیاری بکە و بە دوگمەکانی سەرەوە و خوارەوە ڕیزیان بکە.', 'Tick the columns to show; move the selected one up or down.')}</p>
      <div className="row" style={{ alignItems: 'stretch', gap: 8 }}>
        <div className="col-chooser grow" role="listbox">
          {list.map((k) => (
            <div key={k} className={at === k ? 'cc-item on' : 'cc-item'} onMouseDown={() => setAt(k)}>
              <Checkbox label={columnName(byKey.get(k)!)} checked={shown.has(k)} onValue={(v) => setShown((s) => { const n = new Set(s); if (v) n.add(k); else n.delete(k); return n; })} />
            </div>
          ))}
        </div>
        <div className="col" style={{ gap: 6 }}>
          <Button size="sm" onClick={() => move(-1)} disabled={!at || list.indexOf(at) === 0}><span className="flip-v"><Icon name="chevd" /></span>{w('سەرەوە', 'Up')}</Button>
          <Button size="sm" onClick={() => move(1)} disabled={!at || list.indexOf(at) === list.length - 1}><Icon name="chevd" />{w('خوارەوە', 'Down')}</Button>
        </div>
      </div>
    </Dialog>
  );
}
