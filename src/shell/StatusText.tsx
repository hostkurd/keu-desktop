import { useEffect, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { useDoc } from './docs';

/** Text a screen shows in the status bar while its tab is showing. */
export function StatusText({ children }: { children: ReactNode }) {
  const { active } = useDoc();
  const [slot, setSlot] = useState<HTMLElement | null>(null);
  useEffect(() => setSlot(document.getElementById('status-slot')), []);
  return active && slot ? createPortal(<span>{children}</span>, slot) : null;
}
