/**
 * Opening a Portal tab screen at a given view (e.g. Accounts > Code given)
 * from another screen's ribbon. Each screen is its own document tab with its
 * own state, so the wanted view is handed over here and picked up on open.
 */
type Listener = (view: string) => void;
const wanted = new Map<string, string>();
const listeners = new Map<string, Set<Listener>>();

export function askView(screen: string, view: string) {
  wanted.set(screen, view);
  listeners.get(screen)?.forEach((l) => l(view));
}

/** The view another screen asked for, once (then forgotten). */
export function takeView(screen: string): string | undefined {
  const v = wanted.get(screen);
  wanted.delete(screen);
  return v;
}

export function onView(screen: string, l: Listener) {
  if (!listeners.has(screen)) listeners.set(screen, new Set());
  listeners.get(screen)!.add(l);
  return () => { listeners.get(screen)?.delete(l); };
}

/** Any one of these shows the Portal tab and the portal buttons; with none of them, all of it is hidden. */
export const PORTAL_PERMISSIONS = ['portal.requests', 'portal.accounts', 'portal.messages'];
export const canUsePortal = (can: (p: string) => boolean) => PORTAL_PERMISSIONS.some(can);

export const PORTAL_PATHS = { requests: '/portal', accounts: '/portal/accounts', summary: '/portal/summary', messages: '/portal/messages' } as const;
