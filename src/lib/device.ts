import { invoke } from '@tauri-apps/api/core';
import { useQuery } from '@tanstack/react-query';
import { inTauri } from './api';
import { APP_VERSION } from '../version';

/**
 * This computer, as the license sees it. machine_id is Windows' own
 * MachineGuid, so reinstalling the app keeps the same activation. The server
 * also records the IP address it sees and the staff member who signs in.
 */
export type DeviceInfo = {
  machine_id: string;
  name: string;
  user: string;
  os: string;
  app_version: string;
};

const KEY = 'keu.device';

/** The token the server gave this computer when it was activated (sent with every request). */
export function deviceToken(): string | null {
  return localStorage.getItem(KEY);
}

export function setDeviceToken(token: string | null) {
  if (token) localStorage.setItem(KEY, token);
  else localStorage.removeItem(KEY);
}

export async function deviceInfo(): Promise<DeviceInfo> {
  if (inTauri) {
    const info = await invoke<Omit<DeviceInfo, 'app_version'>>('device_info');
    return { ...info, app_version: APP_VERSION };
  }
  // Browser (development): a made-up id kept in this browser.
  const dev = localStorage.getItem('keu.device.dev.info');
  if (dev) return { ...(JSON.parse(dev) as Omit<DeviceInfo, 'app_version'>), app_version: APP_VERSION };
  let id = localStorage.getItem('keu.device.dev');
  if (!id) {
    id = crypto.randomUUID();
    localStorage.setItem('keu.device.dev', id);
  }
  return { machine_id: id, name: 'BROWSER', user: 'dev', os: navigator.platform || 'Browser', app_version: APP_VERSION };
}

export function useDeviceInfo() {
  return useQuery({ queryKey: ['device-info'], queryFn: deviceInfo, staleTime: Infinity });
}
