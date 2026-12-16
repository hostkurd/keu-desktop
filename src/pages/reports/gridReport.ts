import type { ReportDef } from './defs';
import type { ReportDoc } from './model';

/**
 * Lists sent to the report viewer as they are on screen (the Engineers or
 * Bureaus list with its search, filters, shown columns and grouping): the
 * viewer opens `grid:<id>` and shows the document kept here.
 */
const docs = new Map<string, ReportDoc>();
let next = 1;

export function keepGridDoc(doc: ReportDoc): string {
  const id = `grid:${next++}`;
  docs.set(id, doc);
  // Keep only the last few; each viewer reads its own once it opens.
  if (docs.size > 8) docs.delete(docs.keys().next().value!);
  return id;
}

export const isGridKey = (key: string) => key.startsWith('grid:');

/** A report definition for a kept list: no filters, the document as it was sent. */
export function gridDef(key: string): ReportDef | undefined {
  const doc = docs.get(key);
  if (!doc) return undefined;
  return {
    key,
    name: { ku: doc.title, en: doc.title },
    hint: { ku: doc.subtitle ?? '', en: doc.subtitle ?? '' },
    filters: [],
    build: async () => doc,
  };
}
