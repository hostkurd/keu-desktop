import { useEffect, useSyncExternalStore } from 'react';
import { invoke } from '@tauri-apps/api/core';
import { listen } from '@tauri-apps/api/event';
import { inTauri } from '../lib/api';

/**
 * The files White background needs: the model that finds the person and the
 * engine that runs it. They are not in the app or its setup. The first time
 * someone uses White background this PC downloads them from the CDN into the
 * tools folder next to the .exe (src-tauri/src/photo_tool.rs, which also
 * holds their checksums). They run as a Windows program, so White background
 * works only in the installed app, not in the browser (development).
 */
export type ToolState = {
  state: 'unknown' | 'missing' | 'loading' | 'ready' | 'failed';
  /** MB downloaded so far */
  done: number;
  /** The files could not be written on this PC (not a network problem). */
  disk?: boolean;
};
export const TOOL_MB = 120;

let now: ToolState = { state: 'unknown', done: 0 };
const subs = new Set<() => void>();
const put = (s: ToolState) => { now = s; subs.forEach((f) => f()); };

let checking: Promise<void> | null = null;
/** Looks once per start whether the files are on this PC. */
function check() {
  if (now.state !== 'unknown') return Promise.resolve();
  checking ??= (inTauri ? invoke<boolean>('photo_tool_ready') : Promise.resolve(false))
    .catch(() => false)
    .then((ok) => { checking = null; if (now.state === 'unknown') put({ state: ok ? 'ready' : 'missing', done: 0 }); });
  return checking;
}

/** Downloads the files unless they are here or already on their way. */
export async function getTools() {
  await check();
  if (now.state === 'ready' || now.state === 'loading') return;
  put({ state: 'loading', done: 0 });
  let stop: (() => void) | undefined;
  try {
    stop = await listen<number>('photo-tool-progress', (e) => { if (now.state === 'loading') put({ state: 'loading', done: e.payload / 1e6 }); });
    await invoke('photo_tool_download');
    put({ state: 'ready', done: TOOL_MB });
  } catch (e) {
    put({ state: 'failed', done: 0, disk: String(e).startsWith('disk:') });
  } finally {
    stop?.();
  }
}

/** Deletes the files from this PC; they are downloaded again when next used. */
export async function removeTools() {
  await invoke('photo_tool_remove');
  put({ state: 'missing', done: 0 });
}

/** How much each pixel of a 512 x 512 photo (RGB bytes) belongs to the person, 0 to 255. */
export async function findPerson(rgb: Uint8Array): Promise<Uint8Array> {
  return new Uint8Array(await invoke<ArrayBuffer>('photo_tool_cut', rgb));
}
/** After findPerson failed: when a file is gone or damaged, the next use downloads it again. */
export function toolsFailed(e: unknown) {
  if (String(e).startsWith('files:')) put({ state: 'missing', done: 0 });
}

export function useTools() {
  useEffect(() => { void check(); }, []);
  return useSyncExternalStore((f) => { subs.add(f); return () => { subs.delete(f); }; }, () => now);
}
