/** The engineers this computer opened last, newest first (for Ctrl+K). */
export type RecentEngineer = { id: number; keu_id: number; full_name: string };

const KEY = 'keu.recentEngineers';
const MAX = 8;

export function recentEngineers(): RecentEngineer[] {
  try {
    const list = JSON.parse(localStorage.getItem(KEY) ?? '[]');
    return Array.isArray(list) ? list.slice(0, MAX) : [];
  } catch {
    return [];
  }
}

export function rememberEngineer(e: RecentEngineer): void {
  const list = [{ id: e.id, keu_id: e.keu_id, full_name: e.full_name }, ...recentEngineers().filter((x) => x.id !== e.id)].slice(0, MAX);
  localStorage.setItem(KEY, JSON.stringify(list));
}
