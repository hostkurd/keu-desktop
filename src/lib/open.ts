import { invoke } from '@tauri-apps/api/core';

/** Open an https link (a signed document link) in the default browser or viewer. */
export const openUrl = (url: string) => invoke('open_url', { url });
