import { useEffect, useState } from 'react';
import { useI18n } from '../lib/i18n';
import { Dialog } from '../ui/popups';

/** Opens the keyboard shortcuts list from anywhere (File menu, user menu). */
export function showShortcuts() {
  window.dispatchEvent(new Event('keu:shortcuts'));
}

type Row = [keys: string, ku: string, en: string];
type Group = { ku: string; en: string; rows: Row[] };

const GROUPS: Group[] = [
  {
    ku: 'گشتی', en: 'Everywhere',
    rows: [
      ['Ctrl+K', 'گەڕانی فەرمان و ئەندازیار و نووسینگە', 'Search commands, engineers and bureaus'],
      ['Ctrl+W', 'داخستنی تابی ئێستا', 'Close the current tab'],
      ['Ctrl+Tab', 'تابی دواتر (Shift بۆ پێشوو)', 'Next tab (Shift for the previous one)'],
      ['Ctrl+,', 'ڕێکخستنەکان', 'Settings'],
      ['Ctrl+F1', 'شاردنەوە / پیشاندانی ڕیبن', 'Hide or show the ribbon'],
      ['F1', 'ئەم لیستەی کورتەڕێیەکان', 'This shortcuts list'],
      ['Esc', 'داخستنی پەنجەرە یان مێنیو', 'Close a dialog or menu'],
    ],
  },
  {
    ku: 'لە هەموو لیستێک', en: 'In every list',
    rows: [
      ['Ctrl+F', 'چوونە ناو گەڕان', 'Go to search'],
      ['F5', 'نوێکردنەوەی لیست', 'Refresh the list'],
      ['↑ ↓', 'جوڵان لە نێوان ڕیزەکان', 'Move between rows'],
      ['Enter / F2', 'کردنەوەی فۆڕمی دەستکاری', 'Open the edit form'],
      ['Ctrl+N', 'زیادکردنی نوێ', 'Add new'],
      ['Delete', 'سڕینەوە', 'Delete'],
      ['Ctrl+P', 'چاپکردن (لە پارەدانەکان: پسوولە)', 'Print (in Payments: the receipt)'],
      ['Ctrl+C', 'کۆپیکردنی ژمارەی تەلەفۆن (لیستی پەیوەندی)', 'Copy the phone number (call list)'],
    ],
  },
  {
    ku: 'ئەندازیاران', en: 'Engineers',
    rows: [
      ['Alt+Enter', 'پرۆفایلی ئەندازیار', 'Engineer profile'],
      ['Ctrl+M', 'پارەدانی نوێ', 'New payment'],
      ['F4', 'بەشداربوونی ساڵانە', 'Yearly fees'],
      ['Ctrl+D', 'بەڵگەنامەکان', 'Documents'],
      ['Ctrl+L', 'نووسراوی نوێ', 'New letter'],
    ],
  },
  {
    ku: 'لیستی پەیوەندی تازەکردنەوە', en: 'Renewal call list',
    rows: [
      ['Enter', 'تۆمارکردنی پەیوەندی', 'Record a call'],
      ['Ctrl+M', 'وەرگرتنی پارەی تازەکردنەوە', 'Take the renewal payment'],
      ['Alt+Enter', 'کردنەوەی نووسینگە', 'Open the bureau'],
    ],
  },
];

/** Mounted once in the shell: F1 or showShortcuts() opens it. */
export function ShortcutsDialog() {
  const { lang } = useI18n();
  const [open, setOpen] = useState(false);

  useEffect(() => {
    const show = () => setOpen(true);
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'F1' && !e.ctrlKey && !e.metaKey && !e.altKey) { e.preventDefault(); setOpen((o) => !o); }
    };
    window.addEventListener('keu:shortcuts', show);
    window.addEventListener('keydown', onKey);
    return () => { window.removeEventListener('keu:shortcuts', show); window.removeEventListener('keydown', onKey); };
  }, []);

  if (!open) return null;
  const ku = lang === 'ku';
  return (
    <Dialog title={ku ? 'کورتەڕێکانی تەختەکلیل' : 'Keyboard shortcuts'} subtitle={ku ? 'هەموو کورتەڕێیەکان لە مێنیوی کلیکی ڕاستیش دیارن' : 'Every right-click menu shows its shortcuts too'} icon="keyboard" width={760} closeOnOverlay onClose={() => setOpen(false)}>
      <div className="sc-grid">
        {GROUPS.map((g) => (
          <section key={g.en} className="sc-group">
            <h4>{ku ? g.ku : g.en}</h4>
            {g.rows.map(([k, rku, ren]) => (
              <div key={k + ren} className="sc-row">
                <span>{ku ? rku : ren}</span>
                <span className="sc-keys">{k.split(' / ').map((part, i) => (
                  <span key={part}>{i > 0 && <span className="muted"> / </span>}{part.split('+').map((p, j) => <span key={p}>{j > 0 && '+'}<kbd>{p}</kbd></span>)}</span>
                ))}</span>
              </div>
            ))}
          </section>
        ))}
      </div>
    </Dialog>
  );
}
