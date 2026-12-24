import { useEffect, useState, type ReactNode } from 'react';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { api, type Page, type Query } from '../lib/api';
import { useI18n } from '../lib/i18n';
import type { ListSearch } from '../lib/listSearch';
import { RibbonButton, RibbonGroup } from '../shell/ribbon';
import { DataTable, type Grid } from './DataTable';
import { useGridExport } from './gridExport';
import { Button, SearchBox, Spinner } from './controls';
import { Icon, type IconName } from './Icon';
import { Pager, Toolbar } from './layout';
import { Menu, useMenu } from './popups';

/* ---- rows ---------------------------------------------------------------- */

/** Every row of a list, page by page (the API serves at most 5,000 a page). */
export async function fetchAllPages<T>(path: string, query: Query, perPage = 5000, maxPages = 10): Promise<T[]> {
  const out: T[] = [];
  for (let page = 1; page <= maxPages; page++) {
    const r = await api.get<Page<T>>(path, { ...query, page, per_page: perPage });
    out.push(...r.data);
    if (page >= r.meta.last_page) break;
  }
  return out;
}

/**
 * The rows of a list screen: one page normally, or every row while the list
 * is grouped (groups need all rows). `all` loads every row when the list has
 * its own way (Engineers: /engineers/export).
 */
export function useListRows<T>({ queryKey, path, query, page, perPage, grid, all }: {
  queryKey: string; path: string; query: Query; page: number; perPage: number; grid: Grid<T>;
  all?: (query: Query) => Promise<T[]>;
}) {
  const loadAll = () => (all ? all(query) : fetchAllPages<T>(path, query));
  const list = useQuery({
    queryKey: [queryKey, query, grid.grouped ? 'all' : page],
    queryFn: async (): Promise<Page<T>> => {
      if (!grid.grouped) return api.get<Page<T>>(path, { ...query, page, per_page: perPage });
      const rows = await loadAll();
      return { data: rows, meta: { page: 1, per_page: rows.length, total: rows.length, last_page: 1 } } as Page<T>;
    },
    placeholderData: keepPreviousData,
  });
  const rows = list.data?.data ?? [];
  return {
    list,
    rows,
    total: list.data?.meta.total ?? 0,
    lastPage: list.data?.meta.last_page ?? 1,
    /** Every row as filtered now (for Excel and PDF). */
    loadAll: async () => (grid.grouped ? rows : loadAll()),
  };
}

/** The first row stays selected when the rows change; an exact number found is selected. */
export function useListSelection<T>(rows: T[], id: (r: T) => number, exactRow: T | null) {
  const [selected, setSelected] = useState<number | null>(null);
  useEffect(() => {
    if (exactRow) setSelected(id(exactRow));
  }, [exactRow ? id(exactRow) : null]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (rows.length > 0 && !rows.some((r) => id(r) === selected)) setSelected(id(rows[0]));
  }, [rows, selected]); // eslint-disable-line react-hooks/exhaustive-deps
  return { selected, setSelected, chosen: rows.find((r) => id(r) === selected) ?? null };
}

/* ---- search box ---------------------------------------------------------- */

export type ScopeDef = { label: string; placeholder: string; icon: IconName };

/** The list search box, with a "Search in" button when the list has scopes. */
export function ListSearchBox<S extends string>({ search, scopes, placeholder, tip, width = 380, onEnter }: {
  search: ListSearch<S>;
  /** Where the search can look; leave out for a plain box. */
  scopes?: Record<S, ScopeDef>;
  /** Placeholder without scopes. */
  placeholder?: string;
  tip?: string;
  width?: number;
  onEnter?: () => void;
}) {
  const { t } = useI18n();
  const menu = useMenu();
  const def = scopes?.[search.scope];
  return (
    <>
      <SearchBox value={search.q} onValue={search.setQ} placeholder={`${def?.placeholder ?? placeholder ?? ''}  (Ctrl+F)`} width={width} inputRef={search.inputRef}
        onEnter={onEnter}
        scope={scopes && def ? { label: def.label, title: tip, onOpen: (b) => {
          const r = b.getBoundingClientRect();
          const rtl = document.documentElement.dir === 'rtl';
          menu.open({ x: rtl ? r.right : r.left, y: r.bottom + 4, head: t('searchIn'), items: (Object.keys(scopes) as S[]).map((s) => ({
            label: <span className="row" style={{ gap: 8 }}>{scopes[s].label}{s === search.scope && <Icon name="check" size={13} />}</span>,
            icon: scopes[s].icon, tone: 'blue' as const, onSelect: () => search.setScope(s),
          })) });
        } } : undefined} />
      <Menu state={menu.state} onClose={menu.close} />
    </>
  );
}

/* ---- export -------------------------------------------------------------- */

export type ListExport<T> = ReturnType<typeof useGridExport<T>>;
export type ListSource<T> = Parameters<ListExport<T>['excel']>[0];

/** The "Export" ribbon group of a list: Excel, PDF and Print. */
export function ExportRibbonGroup<T>({ exporter, source, total, print = true, printShortcut = true }: { exporter: ListExport<T>; source: () => ListSource<T>; total: number; print?: boolean; printShortcut?: boolean }) {
  const { t } = useI18n();
  const off = !!exporter.busy || total === 0;
  return (
    <RibbonGroup label={t('exportGroup')}>
      <RibbonButton icon="excel" tone="green" label={exporter.busy === 'excel' ? t('loading') : t('rbExcel')} onClick={() => exporter.excel(source())} disabled={off} />
      <RibbonButton icon="pdf" tone="red" label={exporter.busy === 'pdf' ? t('loading') : t('rbPdf')} onClick={() => exporter.pdf(source())} disabled={off} />
      {print && <RibbonButton icon="print" tone="blue" label={t('rbPrintList')} onClick={() => exporter.print(source())} disabled={off} shortcut={printShortcut ? 'Ctrl+P' : undefined} />}
    </RibbonGroup>
  );
}

/* ---- the frame ----------------------------------------------------------- */

export type ListChip = { key: string; text: string; onClear: () => void };

type FrameProps<T> = {
  /** The search box (ListSearchBox) and anything before it. */
  search: ReactNode;
  chips?: ListChip[];
  /** After the chips, such as a legend of the colours in the table. */
  tools?: ReactNode;
  fetching?: boolean;
  total: number;
  exporter: ListExport<T>;
  source: () => ListSource<T>;
  /** Between the toolbar and the table (Payments: the totals cards). */
  above?: ReactNode;
  /** The table: everything DataTable takes except rows layout, which comes from grid. */
  table: Omit<Parameters<typeof DataTable<T>>[0], 'grid' | 'total' | 'columns'>;
  grid: Grid<T>;
  pager: { page: number; lastPage: number; perPage: number; onPage: (p: number) => void };
};

/**
 * One list screen's middle: toolbar (search, filter chips, count, Excel and
 * PDF), the data table with its grid layout, and the pages (hidden while
 * grouped, when every row is shown).
 */
export function ListFrame<T>({ search, chips = [], tools, fetching, total, exporter, source, above, table, grid, pager }: FrameProps<T>) {
  const { t, number } = useI18n();
  return (
    <div className="col grow" style={{ minWidth: 0 }}>
      <Toolbar>
        {search}
        {chips.map((c) => (
          <button key={c.key} type="button" className="chip info" onClick={c.onClear} aria-label={`${t('clear')} ${c.text}`}>
            {c.text} <Icon name="x" size={11} />
          </button>
        ))}
        <span className="grow" />
        {tools}
        {(fetching || exporter.busy) && <Spinner size={16} />}
        <span className="muted small">{number(total)} {t('results')}</span>
        <Button size="sm" icon="excel" onClick={() => exporter.excel(source())} busy={exporter.busy === 'excel'} disabled={total === 0}>Excel</Button>
        <Button size="sm" icon="pdf" onClick={() => exporter.pdf(source())} busy={exporter.busy === 'pdf'} disabled={total === 0}>PDF</Button>
      </Toolbar>
      {above}
      <DataTable {...table} grid={grid} columns={grid.columns} total={total} />
      {!grid.grouped && <Pager page={pager.page} lastPage={pager.lastPage} perPage={pager.perPage} total={total} onPage={pager.onPage} />}
      {exporter.element}
    </div>
  );
}

/** Export source text: the search and filter chips in use, for the PDF subtitle. */
export const describeFilters = (searchLabel: string, text: string, chips: ListChip[]) =>
  [text && `${searchLabel}: ${text}`, ...chips.map((c) => c.text)].filter(Boolean).join(' · ');
