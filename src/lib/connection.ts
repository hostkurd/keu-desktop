import { useSyncExternalStore } from 'react';

/**
 * Whether the app can reach the KEU server (Khalat, 2026-12-15).
 *
 * Every API request reports here: an answer of any kind means the server is
 * reachable, a network failure or a timeout means it is not. While it is
 * down, the app asks the server again on its own (5 s, 10 s, 20 s, then every
 * 30 s) and once it answers, everything that listens with onReconnect runs
 * (the app refreshes its data and says "Connected again").
 *
 * - 'no-internet': Windows says this computer has no network.
 * - 'no-server': there is a network but the server does not answer.
 */
export type ConnectionStatus = 'ok' | 'no-internet' | 'no-server';

export type Connection = {
  status: ConnectionStatus;
  /** When the connection was lost (ms). */
  since: number | null;
  /** The last time the server answered (ms): lists show data from then. */
  lastOk: number | null;
  /** When the next automatic try is due (ms). */
  nextTry: number | null;
  checking: boolean;
};

let state: Connection = { status: 'ok', since: null, lastOk: null, nextTry: null, checking: false };
const listeners = new Set<() => void>();
const reconnectListeners = new Set<() => void>();

function setState(next: Partial<Connection>) {
  state = { ...state, ...next };
  listeners.forEach((l) => l());
}

export function useConnection(): Connection {
  return useSyncExternalStore((l) => { listeners.add(l); return () => listeners.delete(l); }, () => state);
}

export const isOffline = () => state.status !== 'ok';

/** Runs every time the server answers again after the connection was lost. */
export function onReconnect(fn: () => void): () => void {
  reconnectListeners.add(fn);
  return () => reconnectListeners.delete(fn);
}

/** A request got an answer from the server (any status code). */
export function reportOk() {
  const was = state.status;
  if (was === 'ok') {
    state.lastOk = Date.now();
    return;
  }
  stopTimer();
  attempt = 0;
  setState({ status: 'ok', since: null, nextTry: null, checking: false, lastOk: Date.now() });
  reconnectListeners.forEach((fn) => fn());
}

/** A request failed without an answer (network down, server down, timed out). */
export function reportFail() {
  const status: ConnectionStatus = navigator.onLine ? 'no-server' : 'no-internet';
  if (state.status === 'ok') setState({ status, since: Date.now(), checking: false });
  else setState({ status, checking: false });
  schedule();
}

/** The check the app makes while the server is down: a small public request. */
let probe: () => Promise<unknown> = async () => {};
export function setConnectionProbe(fn: () => Promise<unknown>) {
  probe = fn;
}

const DELAYS = [5_000, 10_000, 20_000, 30_000];
let attempt = 0;
let timer: number | undefined;

function stopTimer() {
  if (timer !== undefined) window.clearTimeout(timer);
  timer = undefined;
}

function schedule() {
  stopTimer();
  const delay = DELAYS[Math.min(attempt, DELAYS.length - 1)];
  attempt++;
  setState({ nextTry: Date.now() + delay });
  timer = window.setTimeout(() => void checkNow(), delay);
}

/** Try the server now (the Retry button, or the timer). */
export async function checkNow() {
  if (state.checking) return;
  stopTimer();
  setState({ checking: true, nextTry: null });
  try {
    await probe();
  } catch {
    // request() has already reported the failure, which schedules the next try.
  }
  if (state.checking) setState({ checking: false });
}

if (typeof window !== 'undefined') {
  window.addEventListener('offline', () => { if (state.status !== 'no-internet') reportFail(); });
  window.addEventListener('online', () => { if (state.status !== 'ok') { attempt = 0; void checkNow(); } });
}

/** True for an error that means "no answer from the server" (see ApiError). */
export function isConnectionError(e: unknown): boolean {
  return !!e && typeof e === 'object' && (e as { status?: number }).status === 0;
}
