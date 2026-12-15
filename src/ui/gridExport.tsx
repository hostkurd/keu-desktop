import { useState, type ReactNode } from 'react';
import { useI18n } from '../lib/i18n';
import { saveBinary } from '../lib/files';
import { openSavedFile, showSavedFile } from '../lib/csv';
import { buildXlsx } from '../lib/xlsx';
import { useReportViewer } from '../pages/reports/ReportViewer';
import { keepGridDoc } from '../pages/reports/gridReport';
import type { Block, Cell, Column as ReportColumn, ReportDoc } from '../pages/reports/model';
import { columnName, groupRows, type Column, type Grid, type GroupNode } from './DataTable';
import { Button } from './controls';
import { Dialog, MessageBox, useToast } from './popups';

type Source<T> = {
  /** Report title and Excel sheet name, e.g. "Bureaus". */
  title: string;
  /** File name without extension. */
  fileName: string;
  /** The search and filters in use, shown under the title. */
  subtitle?: string;
  grid: Grid<T>;
  /** The whole filtered list (every page). */
  rows: () => Promise<T[]>;
  /** How many rows the list has (asks first above `warnAbove`). */
  total: number;
};

const WARN_ABOVE = 1000;
type Kind = 'excel' | 'pdf' | 'print';

/** Columns that can be exported: grouped columns first (they are not in the table), then the shown ones. */
function exportColumns<T>(grid: Grid<T>): Column<T>[] {
  const group = grid.layout.group.map((k) => grid.all.find((c) => c.key === k)!).filter(Boolean);
  return [...group, ...grid.columns].filter((c) => c.text);
}

/** Rows in screen order: grouped rows come group by group. */
function ordered<T>(rows: T[], grid: Grid<T>): T[] {
  const group = grid.layout.group.map((k) => grid.all.find((c) => c.key === k)!).filter(Boolean);
  if (!group.length) return rows;
  const out: T[] = [];
  const walk = (nodes: GroupNode<T>[]) => nodes.forEach((n) => (n.children ? walk(n.children) : out.push(...n.rows)));
  walk(groupRows(rows, group));
  return out;
}

const value = <T,>(c: Column<T>, r: T) => {
  const v = c.text!(r);
  return v === undefined ? null : v;
};

/**
 * Excel, PDF and Print for a list as it is on screen: the same search and
 * filters, the shown columns in their order, and the grouping. Excel saves a
 * real .xlsx; PDF and Print open the list in the report viewer (A4 pages)
 * and save or print from there.
 */
export function useGridExport<T>() {
  const { lang, number } = useI18n();
  const w = (ku: string, en: string) => (lang === 'en' ? en : ku);
  const toast = useToast();
  const report = useReportViewer();
  const [busy, setBusy] = useState<Kind | null>(null);
  const [ask, setAsk] = useState<{ kind: Kind; src: Source<T> } | null>(null);
  const [saved, setSaved] = useState<{ path: string; rows: number } | null>(null);

  const excel = async (src: Source<T>, rows: T[]) => {
    const cols = exportColumns(src.grid);
    const list = ordered(rows, src.grid);
    const path = await saveBinary(`${src.fileName}-${new Date().toISOString().slice(0, 10)}.xlsx`, 'Excel', 'xlsx', buildXlsx([{
      name: src.title, rtl: lang === 'ku',
      header: cols.map(columnName),
      rows: list.map((r) => cols.map((c) => value(c, r))),
    }]));
    if (path === null) return;
    if (path) setSaved({ path, rows: list.length });
    else toast(`${number(list.length)} ${w('ڕیز هەناردە کرا', 'rows exported')}`);
  };

  const doc = (src: Source<T>, rows: T[]): ReportDoc => {
    const cols = src.grid.columns.filter((c) => c.text);
    const group = src.grid.layout.group.map((k) => src.grid.all.find((c) => c.key === k)!).filter(Boolean);
    const rcols: ReportColumn[] = [
      { label: '#', kind: 'num', width: '4%' },
      ...cols.map((c): ReportColumn => ({ label: columnName(c), kind: c.sum ? 'num' : c.ltr ? 'ltr' : 'text', bold: c.bold })),
    ];
    const sumCols = cols.filter((c) => c.sum);
    const foot = (list: T[]): Cell[] | undefined => (sumCols.length
      ? [w('کۆ', 'Total'), ...cols.map((c, i) => (i === 0 && !c.sum ? number(list.length) : c.sum ? number(list.reduce((n, r) => n + (c.sum!(r) || 0), 0)) : ''))]
      : undefined);
    const table = (list: T[], title?: string): Block => ({
      kind: 'table', title, columns: rcols,
      rows: list.map((r, i) => [i + 1, ...cols.map((c): Cell => {
        const v = value(c, r);
        return c.sum && typeof v === 'number' ? number(v) : v;
      })]),
      foot: foot(list),
      empty: w('هیچ نییە', 'Nothing to show'),
    });
    const blocks: Block[] = [];
    const walk = (nodes: GroupNode<T>[], trail: string[]) => {
      for (const n of nodes) {
        const label = [...trail, `${columnName(n.column)}: ${n.value || w('(بەتاڵ)', '(empty)')}`];
        if (n.children) walk(n.children, label);
        else blocks.push(table(n.rows, `${label.join(' › ')}  (${number(n.rows.length)})`));
      }
    };
    if (group.length) walk(groupRows(rows, group), []);
    else blocks.push(table(rows));
    return {
      title: src.title,
      subtitle: [src.subtitle, `${number(rows.length)} ${w('ڕیز', 'rows')}`].filter(Boolean).join(' · '),
      orientation: cols.length > 6 ? 'landscape' : 'portrait',
      fileName: `${src.fileName}-${new Date().toISOString().slice(0, 10)}`,
      blocks,
    };
  };

  const run = async (kind: Kind, src: Source<T>) => {
    setAsk(null);
    setBusy(kind);
    try {
      const rows = await src.rows();
      if (kind === 'excel') await excel(src, rows);
      else report(keepGridDoc(doc(src, rows)), { auto: kind });
    } catch (e) {
      toast(`${w('هەناردن سەرکەوتوو نەبوو', 'Export failed')}: ${e instanceof Error ? e.message : String(e)}`, 'bad');
    } finally {
      setBusy(null);
    }
  };

  const start = (kind: Kind) => (src: Source<T>) => (src.total > WARN_ABOVE ? setAsk({ kind, src }) : void run(kind, src));

  const element: ReactNode = (
    <>
      {ask && (
        <MessageBox kind="question" title={w('لیستێکی گەورە', 'A large list')} onClose={() => setAsk(null)}
          buttons={[{ label: w('بەردەوام بە', 'Continue'), primary: true, onClick: () => void run(ask.kind, ask.src) }, { label: w('پاشگەزبوونەوە', 'Cancel'), focus: true, onClick: () => setAsk(null) }]}>
          <p>{w(`ئەم لیستە ${number(ask.src.total)} ڕیزە. هەناردنی کەمێک کاتی دەوێت.`, `This list has ${number(ask.src.total)} rows. Exporting it takes a little while.`)}</p>
          <p className="muted small">{w('بۆ لیستێکی بچووکتر، گەڕان یان فلتەر بەکاربهێنە.', 'Use the search or filters for a shorter list.')}</p>
        </MessageBox>
      )}
      {saved && (
        <Dialog title={w('فایلەکە پاشەکەوت کرا', 'File saved')} icon="excel" iconTone="green" width={500} onClose={() => setSaved(null)}
          footer={<>
            <Button onClick={() => { void showSavedFile(saved.path); setSaved(null); }}>{w('پیشاندان لە فۆڵدەر', 'Show in folder')}</Button>
            <span className="grow" />
            <Button onClick={() => setSaved(null)}>{w('داخستن', 'Close')}</Button>
            <Button variant="primary" icon="excel" onClick={() => { void openSavedFile(saved.path); setSaved(null); }}>{w('کردنەوەی فایل', 'Open file')}</Button>
          </>}>
          <p style={{ margin: 0 }}>{number(saved.rows)} {w('ڕیز هەناردە کرا', 'rows exported')}.</p>
          <p className="muted small ltr" dir="ltr" style={{ margin: '8px 0 0', wordBreak: 'break-all' }}>{saved.path}</p>
        </Dialog>
      )}
    </>
  );

  return { excel: start('excel'), pdf: start('pdf'), print: start('print'), busy, element };
}
