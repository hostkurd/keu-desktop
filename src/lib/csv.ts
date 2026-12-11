import { invoke } from '@tauri-apps/api/core';
import { inTauri } from './api';

/** CSV text that Excel opens with Kurdish text intact (UTF-8 with a byte-order mark). */
export function buildCsv(header: string[], rows: (string | number | null | undefined)[][]): string {
  const cell = (v: string | number | null | undefined) => {
    const s = v === null || v === undefined ? '' : String(v);
    return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  return '﻿' + [header, ...rows].map((r) => r.map(cell).join(',')).join('\r\n');
}

/**
 * Save rows as a CSV file. In the app this shows the Windows "Save as" dialog
 * and returns the saved path, or null when cancelled. In a browser (development)
 * it downloads the file and returns ''.
 */
export async function saveCsv(fileName: string, filterName: string, header: string[], rows: (string | number | null | undefined)[][]): Promise<string | null> {
  const text = buildCsv(header, rows);
  if (inTauri) {
    return invoke<string | null>('save_export', { fileName, filterName, extension: 'csv', contents: text });
  }
  const url = URL.createObjectURL(new Blob([text], { type: 'text/csv;charset=utf-8' }));
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  return '';
}

/** Open a file saved by saveCsv in its program (Excel). */
export const openSavedFile = (path: string) => invoke('open_file', { path });
/** Show a file saved by saveCsv in File Explorer. */
export const showSavedFile = (path: string) => invoke('show_in_folder', { path });
