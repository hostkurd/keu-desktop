import { isTauri } from '@tauri-apps/api/core';
import { fetch as tauriFetch } from '@tauri-apps/plugin-http';
import { reportFail, reportOk } from './connection';
import { APP_VERSION } from '../version';

/**
 * The KEU API client. In the Tauri app requests go through the Rust side
 * (tauri-plugin-http), so the server needs no CORS settings; in the browser
 * (npm run dev) they go to /api/v1, which Vite forwards to a local API.
 *
 * The sign-in token lives in this app's own storage and is sent as
 * `Authorization: Bearer flt_...`, and again as `X-FloCMS-Authorization`
 * because shared hosting (cPanel Apache with PHP as CGI/FPM) often drops the
 * Authorization header before PHP sees it. Any 401 signs the user out.
 */

export const DEFAULT_SERVER = import.meta.env.VITE_KEU_API_URL ?? 'https://keu.apps.hostkurd.com/api/v1';

const TOKEN_KEY = 'keu.token';
const SERVER_KEY = 'keu.server';

export const inTauri = isTauri();

export function serverUrl(): string {
  if (!inTauri) return '/api/v1';
  return (localStorage.getItem(SERVER_KEY) || DEFAULT_SERVER).replace(/\/+$/, '');
}

export function setServerUrl(url: string): void {
  const clean = url.trim().replace(/\/+$/, '');
  if (clean === '' || clean === DEFAULT_SERVER) localStorage.removeItem(SERVER_KEY);
  else localStorage.setItem(SERVER_KEY, clean);
}

export function getToken(): string | null {
  return localStorage.getItem(TOKEN_KEY);
}

export function setToken(token: string | null): void {
  if (token) localStorage.setItem(TOKEN_KEY, token);
  else localStorage.removeItem(TOKEN_KEY);
}

/**
 * This computer's activation (lib/device.ts), sent with every request: the
 * server answers 402 to a computer that is not activated.
 */
let deviceHeaders: Record<string, string> = {};
export function setDeviceHeaders(machineId: string, token: string | null): void {
  deviceHeaders = machineId ? { 'X-KEU-Machine': machineId, ...(token ? { 'X-KEU-Device': token } : {}) } : {};
}

/** An answer from the API that is not a success. */
export class ApiError extends Error {
  constructor(
    message: string,
    public readonly status: number,
    /** Field name => messages, for 422 validation errors. */
    public readonly errors: Record<string, string[] | string> = {},
  ) {
    super(message);
  }

  /** The first message for a form field, if any. */
  field(name: string): string | undefined {
    const value = this.errors[name];
    return Array.isArray(value) ? value[0] : value;
  }
}

/** Called on 401 so the app goes back to the sign-in screen. */
let onUnauthorized: () => void = () => {};
export function setUnauthorizedHandler(handler: () => void): void {
  onUnauthorized = handler;
}

/** Called on 402 so the app goes back to the sign-in window, which says why. */
let onLicenseStop: () => void = () => {};
export function setLicenseStopHandler(handler: () => void): void {
  onLicenseStop = handler;
}

const REQUEST_TIMEOUT = 15_000;

/**
 * The text of a "no answer" error (status 0), so any screen that shows
 * e.message says something useful instead of "network". Same words as
 * connNoInternet / connNoServer in lib/i18n.tsx.
 */
function connectionMessage(): string {
  const en = localStorage.getItem('keu.lang') === 'en';
  if (!navigator.onLine) return en ? 'This computer is not connected to the internet.' : 'ئەم کۆمپیوتەرە پەیوەندی بە ئینتەرنێتەوە نییە.';
  return en ? "Can't connect to the server." : 'ناتوانرێت پەیوەندی بە سێرڤەرەوە بکرێت.';
}

export type Query = Record<string, string | number | boolean | null | undefined>;

function withQuery(path: string, query?: Query): string {
  if (!query) return path;
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(query)) {
    if (value === undefined || value === null || value === '') continue;
    params.append(key, typeof value === 'boolean' ? (value ? '1' : '0') : String(value));
  }
  const qs = params.toString();
  return qs ? `${path}${path.includes('?') ? '&' : '?'}${qs}` : path;
}

/** How often a request refused with 429 (too many requests) is sent again. */
const RETRIES_429 = 4;
const sleep = (ms: number) => new Promise<void>((done) => setTimeout(done, ms));

export async function request<T>(method: string, path: string, options: { query?: Query; body?: unknown; headers?: Record<string, string>; quiet401?: boolean } = {}, attempt = 0): Promise<T> {
  // X-KEU-App-Version: Admin > Computers shows which version each computer runs.
  const headers: Record<string, string> = { Accept: 'application/json', 'X-KEU-App-Version': APP_VERSION, ...deviceHeaders, ...options.headers };
  const token = getToken();
  if (token) {
    headers.Authorization = `Bearer ${token}`;
    headers['X-FloCMS-Authorization'] = `Bearer ${token}`;
  }
  if (options.body !== undefined) headers['Content-Type'] = 'application/json';

  const url = serverUrl() + withQuery(path, options.query);
  // A request that gets no answer in 15 s counts as a lost connection, so
  // nothing waits forever (lib/connection.ts shows the bar and tries again).
  const abort = new AbortController();
  const timer = setTimeout(() => abort.abort(), REQUEST_TIMEOUT);
  const init: RequestInit = { method, headers, body: options.body === undefined ? undefined : JSON.stringify(options.body), signal: abort.signal };

  let response: Response;
  try {
    response = inTauri ? await tauriFetch(url, init) : await fetch(url, init);
  } catch {
    reportFail();
    throw new ApiError(connectionMessage(), 0);
  } finally {
    clearTimeout(timer);
  }
  // A proxy's "bad gateway" means the server itself is not answering.
  if (response.status === 502 || response.status === 504) {
    reportFail();
    throw new ApiError(connectionMessage(), 0);
  }
  reportOk();

  // 429: the server's request limit for this computer is used up for the moment
  // (a big batch of uploads). The server refuses before doing anything, so the
  // same request is sent again once it says (Retry-After), instead of failing
  // (Khalat, 2026-12-21).
  if (response.status === 429 && attempt < RETRIES_429) {
    const wait = Number(response.headers.get('Retry-After'));
    const seconds = Number.isFinite(wait) && wait > 0 ? Math.min(wait, 30) : 2 ** attempt;
    await sleep(seconds * 1000 + Math.random() * 500);
    return request<T>(method, path, options, attempt + 1);
  }

  if (response.status === 204) return undefined as T;
  let payload: any = null;
  try {
    payload = await response.json();
  } catch {
    // Not JSON: an HTML error page from the server or a proxy.
  }
  if (!response.ok) {
    if (response.status === 401 && token && !options.quiet401) onUnauthorized();
    // 402: the union's software license stops the app, or this computer is
    // not activated (see lib/license.tsx).
    if (response.status === 402) onLicenseStop();
    throw new ApiError(payload?.message ?? `HTTP ${response.status}`, response.status, payload?.errors ?? {});
  }
  return payload as T;
}

/** A single-item answer: { success, data }. */
export type Single<T> = { success: true; data: T };

/** A page of a list: { data, meta: { page, per_page, total, last_page } }. */
export type Page<T> = {
  success: true;
  data: T[];
  meta: { page: number; per_page: number; total: number; last_page: number };
};

export const api = {
  get: <T>(path: string, query?: Query) => request<T>('GET', path, { query }),
  post: <T>(path: string, body?: unknown, headers?: Record<string, string>) => request<T>('POST', path, { body: body ?? {}, headers }),
  put: <T>(path: string, body: unknown) => request<T>('PUT', path, { body }),
  delete: <T = void>(path: string) => request<T>('DELETE', path),
};
