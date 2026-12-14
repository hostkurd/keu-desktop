import { invoke } from '@tauri-apps/api/core';
import { useQuery } from '@tanstack/react-query';
import { inTauri, setDeviceHeaders } from './api';
import { APP_VERSION } from '../version';

/**
 * This computer, as the license sees it. machine_id is Windows' own
 * MachineGuid, so reinstalling the app keeps the same activation. The server
 * also records the IP address it sees and the staff member who signs in.
 *
 * The token the server gives an activated computer is kept by the Rust side
 * (src-tauri/src/device.rs), encrypted with Windows DPAPI for this computer,
 * not in the web storage, and is sent with every request.
 */
export type DeviceInfo = {
  machine_id: string;
  name: string;
  user: string;
  os: string;
  app_version: string;
};

let info: DeviceInfo | null = null;
let token: string | null = null;

async function readInfo(): Promise<DeviceInfo> {
  if (inTauri) {
    const found = await invoke<Omit<DeviceInfo, 'app_version'>>('device_info');
    return { ...found, app_version: APP_VERSION };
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

/** Read this computer's details and saved activation once, before the first request. */
export async function initDevice(): Promise<void> {
  try {
    info = await readInfo();
    token = inTauri ? await invoke<string | null>('device_token') : localStorage.getItem('keu.device');
  } catch (e) {
    console.error('KEU: this computer could not be read', e);
  }
  setDeviceHeaders(info?.machine_id ?? '', token);
}

/** The token the server gave this computer when it was activated or asked to be. */
export function deviceToken(): string | null {
  return token;
}

export async function setDeviceToken(value: string | null): Promise<void> {
  token = value;
  setDeviceHeaders(info?.machine_id ?? '', token);
  if (inTauri) await invoke('set_device_token', { token: value });
  else if (value) localStorage.setItem('keu.device', value);
  else localStorage.removeItem('keu.device');
}

export async function deviceInfo(): Promise<DeviceInfo> {
  if (!info) await initDevice();
  if (!info) throw new Error('This computer could not be read.');
  return info;
}

export function useDeviceInfo() {
  return useQuery({ queryKey: ['device-info'], queryFn: deviceInfo, staleTime: Infinity });
}
