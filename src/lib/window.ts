import { useEffect } from 'react';
import { getCurrentWindow, LogicalSize } from '@tauri-apps/api/window';
import { invoke } from '@tauri-apps/api/core';
import { inTauri } from './api';

/** Window sizes: a small fixed window for signing in, the full app window after. */
const LOGIN = { width: 880, height: 540 };
const APP = { width: 1366, height: 820, minWidth: 1100, minHeight: 680 };

let shown = false;

/**
 * The main window starts hidden behind a splash screen. Once it has its size and the first
 * screen is drawn, show it (and close the splash), so no blank or wrongly sized window flashes.
 */
function showWhenDrawn() {
  if (shown) return;
  shown = true;
  requestAnimationFrame(() => requestAnimationFrame(() => { void invoke('app_ready').catch(() => {}); }));
}

/**
 * Resizes the (frameless) window for the sign-in screen or the app. null: not known yet
 * (the saved sign-in is still being checked), so the window stays as it is. Does nothing in the browser.
 */
export function useWindowMode(mode: 'login' | 'app' | null) {
  useEffect(() => {
    if (!inTauri || !mode) return;
    const win = getCurrentWindow();
    (async () => {
      try {
        if (mode === 'login') {
          if (await win.isMaximized()) await win.unmaximize();
          await win.setMinSize(null);
          await win.setSize(new LogicalSize(LOGIN.width, LOGIN.height));
          await win.setResizable(false);
          await win.setMaximizable(false);
        } else {
          await win.setResizable(true);
          await win.setMaximizable(true);
          await win.setSize(new LogicalSize(APP.width, APP.height));
          await win.setMinSize(new LogicalSize(APP.minWidth, APP.minHeight));
        }
        await win.center();
      } catch {
        // A refused window call only leaves the size as it was.
      }
      showWhenDrawn();
    })();
  }, [mode]);
}

const INTERACTIVE = 'input, textarea, select, button, a, label, [role="button"], [role="radio"], .no-drag';

/** onMouseDown handler that lets the user move the window by dragging any empty part of an element. */
export function dragWindow(e: React.MouseEvent) {
  if (!inTauri || e.button !== 0) return;
  if ((e.target as HTMLElement).closest(INTERACTIVE)) return;
  e.preventDefault();
  void getCurrentWindow().startDragging();
}

export function minimizeWindow() {
  if (inTauri) void getCurrentWindow().minimize();
}

export function closeWindow() {
  if (inTauri) void getCurrentWindow().close();
}
