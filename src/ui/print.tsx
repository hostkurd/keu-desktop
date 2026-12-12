import type { ReactNode } from 'react';
import { createPortal } from 'react-dom';

/**
 * What a print button prints: drawn outside the app (hidden on screen) and
 * shown alone on paper. Only one PrintArea should be mounted at a time.
 */
export function PrintArea({ children }: { children: ReactNode }) {
  return createPortal(<div className="print-root">{children}</div>, document.body);
}

/** Print the PrintArea on A5 or A4 paper (Windows shows its print dialog). */
export function printNow(paper: 'A5' | 'A4' = 'A4', orientation: 'portrait' | 'landscape' = 'portrait') {
  const style = document.createElement('style');
  style.textContent = `@page { size: ${paper} ${orientation}; margin: 10mm; }`;
  document.head.appendChild(style);
  document.body.classList.add('printing');
  const done = () => {
    document.body.classList.remove('printing');
    style.remove();
    window.removeEventListener('afterprint', done);
  };
  window.addEventListener('afterprint', done);
  window.print();
  // Some WebView builds do not send afterprint: clean up anyway.
  setTimeout(done, 1500);
}
