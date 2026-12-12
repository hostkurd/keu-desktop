import { useEffect, useRef, type ReactNode } from 'react';
import { Spinner } from './controls';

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
};

type Props<T> = {
  columns: Column<T>[];
  rows: T[];
  rowKey: (row: T) => number | string;
  selected?: number | string | null;
  onSelect?: (row: T) => void;
  /** Double click or Enter. */
  /** Extra class names for a row (e.g. 'exact'). */
  rowClass?: (row: T) => string | undefined;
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
};

/**
 * The data grid of list screens: a real table, one selected row, arrow keys
 * to move, Enter or double click to open, the context-menu key or a right
 * click for the row's menu, click a header to sort.
 */
export function DataTable<T>({ columns, rows, rowKey, selected, onSelect, onOpen, onContextMenu, sort, onSort, loading, empty, dim, rowClass, label, fixed }: Props<T>) {
  const tableRef = useRef<HTMLTableElement>(null);
  const index = rows.findIndex((r) => rowKey(r) === selected);

  useEffect(() => {
    tableRef.current?.querySelector('tr.sel')?.scrollIntoView({ block: 'nearest' });
  }, [selected]);

  const onKeyDown = (e: React.KeyboardEvent) => {
    if (rows.length === 0) return;
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      const next = index < 0 ? 0 : Math.max(0, Math.min(rows.length - 1, index + (e.key === 'ArrowDown' ? 1 : -1)));
      onSelect?.(rows[next]);
    } else if (e.key === 'Home' || e.key === 'End') {
      e.preventDefault();
      onSelect?.(rows[e.key === 'Home' ? 0 : rows.length - 1]);
    } else if (e.key === 'Enter' && index >= 0) {
      e.preventDefault();
      onOpen?.(rows[index]);
    } else if ((e.key === 'ContextMenu' || (e.shiftKey && e.key === 'F10')) && index >= 0) {
      e.preventDefault();
      const tr = tableRef.current?.querySelector('tr.sel');
      const r = tr?.getBoundingClientRect();
      if (r) onContextMenu?.(rows[index], document.documentElement.dir === 'rtl' ? r.right - 120 : r.left + 120, r.top + r.height);
    }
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

  return (
    <div className="grid-wrap">
      <table ref={tableRef} className={fixed ? 'grid fixed' : 'grid'} tabIndex={0} aria-label={label} onKeyDown={onKeyDown}>
        <thead>
          <tr>
            {columns.map((c) => (
              <th
                key={c.key}
                scope="col"
                style={{ width: c.width }}
                className={c.sort && onSort ? 'sortable' : undefined}
                aria-sort={sort === c.sort ? 'ascending' : sort === '-' + c.sort ? 'descending' : undefined}
                onClick={() => c.sort && onSort?.(sort === '-' + c.sort ? c.sort : '-' + c.sort)}
              >
                {header(c)}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => {
            const key = rowKey(row);
            const cls = [key === selected ? 'sel' : '', dim?.(row) ? 'dim' : '', rowClass?.(row) ?? ''].filter(Boolean).join(' ');
            return (
              <tr
                key={key}
                className={cls || undefined}
                aria-selected={key === selected}
                onMouseDown={() => onSelect?.(row)}
                onDoubleClick={() => onOpen?.(row)}
                onContextMenu={(e) => {
                  if (!onContextMenu) return;
                  e.preventDefault();
                  onSelect?.(row);
                  onContextMenu(row, e.clientX, e.clientY);
                }}
              >
                {columns.map((c) => (
                  <td key={c.key} className={c.ltr ? 'ltr' : undefined} style={{ fontWeight: c.bold ? 600 : undefined, textAlign: c.ltr ? 'end' : undefined }}>
                    {c.render(row)}
                  </td>
                ))}
              </tr>
            );
          })}
        </tbody>
      </table>
      {!loading && rows.length === 0 && <div className="empty">{empty}</div>}
      {loading && <div className="grid-loading"><Spinner size={24} /></div>}
    </div>
  );
}
