import { useEffect, useSyncExternalStore } from 'react';
import { invoke } from '@tauri-apps/api/core';
import { listen } from '@tauri-apps/api/event';
import { inTauri } from '../lib/api';

/**
 * The two files White background needs: the model that finds the person and
 * the engine that runs it. They are not in the app or its setup. The first
 * time someone uses White background this PC downloads them from the CDN into
 * the tools folder next to the .exe (src-tauri/src/photo_tool.rs, which also
 * holds their checksums).
 *
 * In the browser (development) they come through Vite's /tools proxy and are
 * kept in memory only.
 */
export type ToolState = {
  state: 'unknown' | 'missing' | 'loading' | 'ready' | 'failed';
  /** MB downloaded so far */
  done: number;
  /** The files could not be written on this PC (not a network problem). */
  disk?: boolean;
};
type ToolName = 'person.tflite' | 'vision_wasm_internal.wasm';
export const TOOL_MB = 30.2;

let now: ToolState = { state: 'unknown', done: 0 };
const subs = new Set<() => void>();
const put = (s: ToolState) => { now = s; subs.forEach((f) => f()); };
const memory = new Map<ToolName, ArrayBuffer>();

let checking: Promise<void> | null = null;
/** Looks once per start whether the files are on this PC. */
function check() {
  if (now.state !== 'unknown') return Promise.resolve();
  checking ??= (inTauri ? invoke<boolean>('photo_tool_ready') : Promise.resolve(false))
    .catch(() => false)
    .then((ok) => { checking = null; if (now.state === 'unknown') put({ state: ok ? 'ready' : 'missing', done: 0 }); });
  return checking;
}

async function browserDownload() {
  let done = 0;
  for (const name of ['person.tflite', 'vision_wasm_internal.wasm'] as const) {
    const r = await fetch(`/tools/white-background/1/${name}`);
    if (!r.ok) throw new Error(`download failed (${r.status})`);
    const bytes = await r.arrayBuffer();
    memory.set(name, bytes);
    done += bytes.byteLength;
    put({ state: 'loading', done: done / 1e6 });
  }
}

/** Downloads the files unless they are here or already on their way. */
export async function getTools() {
  await check();
  if (now.state === 'ready' || now.state === 'loading') return;
  put({ state: 'loading', done: 0 });
  let stop: (() => void) | undefined;
  try {
    if (inTauri) {
      stop = await listen<number>('photo-tool-progress', (e) => { if (now.state === 'loading') put({ state: 'loading', done: e.payload / 1e6 }); });
      await invoke('photo_tool_download');
    } else await browserDownload();
    put({ state: 'ready', done: TOOL_MB });
  } catch (e) {
    put({ state: 'failed', done: 0, disk: String(e).startsWith('disk:') });
  } finally {
    stop?.();
  }
}

/** Deletes the files from this PC; they are downloaded again when next used. */
export async function removeTools() {
  if (inTauri) await invoke('photo_tool_remove');
  memory.clear();
  put({ state: 'missing', done: 0 });
}

/** One of the files. When it is gone or damaged, the next use downloads it again. */
export async function toolFile(name: ToolName): Promise<ArrayBuffer> {
  try {
    if (inTauri) return await invoke<ArrayBuffer>('photo_tool_file', { name });
    const bytes = memory.get(name);
    if (!bytes) throw new Error('not downloaded');
    return bytes;
  } catch (e) {
    put({ state: 'missing', done: 0 });
    throw e;
  }
}

export function useTools() {
  useEffect(() => { void check(); }, []);
  return useSyncExternalStore((f) => { subs.add(f); return () => { subs.delete(f); }; }, () => now);
}
