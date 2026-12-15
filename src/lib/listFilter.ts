import { useEffect } from 'react';

/**
 * Open the Engineers or Bureaus list already filtered (the dashboard: click
 * "Civil" to see the Civil engineers). The filter waits here until the list
 * takes it, whether the list is opened now or is already open.
 */
export type ListName = 'engineers' | 'bureaus';
export type ListFilter = Record<string, string>;

let pending: { list: ListName; filter: ListFilter } | null = null;
const EVENT = 'keu:list-filter';

export function openFiltered(open: (path: string) => void, list: ListName, filter: ListFilter) {
  pending = { list, filter };
  open(`/${list}`);
  window.dispatchEvent(new Event(EVENT));
}

/** In a list page: apply a filter sent by openFiltered. */
export function useListFilter(list: ListName, apply: (filter: ListFilter) => void) {
  useEffect(() => {
    const take = () => {
      if (pending?.list !== list) return;
      const { filter } = pending;
      pending = null;
      apply(filter);
    };
    take();
    window.addEventListener(EVENT, take);
    return () => window.removeEventListener(EVENT, take);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [list]);
}
