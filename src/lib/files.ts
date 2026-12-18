import { invoke } from '@tauri-apps/api/core';
import { inTauri } from './api';

function base64(bytes: Uint8Array): string {
  let s = '';
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s);
}

/**
 * Save an Excel, PDF or PNG file. In the app this shows the Windows "Save as" dialog
 * and returns the saved path, or null when cancelled; in a browser it downloads
 * the file and returns ''.
 */
export async function saveBinary(fileName: string, filterName: string, extension: 'xlsx' | 'pdf' | 'png', bytes: Uint8Array): Promise<string | null> {
  if (inTauri) return invoke<string | null>('save_binary', { fileName, filterName, extension, data: base64(bytes) });
  const type = extension === 'pdf' ? 'application/pdf' : extension === 'png' ? 'image/png' : 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
  const url = URL.createObjectURL(new Blob([bytes as BlobPart], { type }));
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  return '';
}
