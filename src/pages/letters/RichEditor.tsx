import { useEffect, useRef, type ReactNode } from 'react';
import { useI18n } from '../../lib/i18n';
import { Icon, type IconName } from '../../ui/Icon';
import { useHost } from '../../ui/popups';

/**
 * A small word-processor box for letter text: bold, italic, underline, lists
 * and alignment. The HTML goes out through onValue; `value` is only read when
 * `version` changes (a new template), so typing never jumps the cursor.
 */
export function RichEditor({ value, version, onValue, dir, extra, minHeight = 320, page }: {
  value: string; version: number; onValue: (html: string) => void; dir: 'rtl' | 'ltr'; extra?: ReactNode; minHeight?: number;
  /** Shows the text on a sheet of paper, with these lines above it (the template editor). */
  page?: ReactNode;
}) {
  const { lang } = useI18n();
  const { doc } = useHost();
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (box.current) box.current.innerHTML = value;
  }, [version]); // eslint-disable-line react-hooks/exhaustive-deps

  const run = (cmd: string, arg?: string) => {
    box.current?.focus();
    doc.execCommand(cmd, false, arg);
    if (box.current) onValue(box.current.innerHTML);
  };
  const start = dir === 'rtl' ? 'justifyRight' : 'justifyLeft';
  const tools: ([IconName, string, () => void] | null)[] = [
    ['bold', lang === 'ku' ? 'ئەستوور' : 'Bold', () => run('bold')],
    ['italic', lang === 'ku' ? 'لار' : 'Italic', () => run('italic')],
    ['underline', lang === 'ku' ? 'هێڵ لەژێر' : 'Underline', () => run('underline')],
    null,
    ['alignstart', lang === 'ku' ? 'ڕێکخستن بە سەرەتا' : 'Align to start', () => run(start)],
    ['aligncenter', lang === 'ku' ? 'ناوەڕاست' : 'Center', () => run('justifyCenter')],
    ['alignjustify', lang === 'ku' ? 'هاوتەریب' : 'Justify', () => run('justifyFull')],
    null,
    ['list', lang === 'ku' ? 'لیستی خاڵدار' : 'Bullets', () => run('insertUnorderedList')],
    ['listnum', lang === 'ku' ? 'لیستی ژمارەدار' : 'Numbering', () => run('insertOrderedList')],
    null,
    ['undo', lang === 'ku' ? 'گەڕانەوە' : 'Undo', () => run('undo')],
    ['redo', lang === 'ku' ? 'دووبارەکردنەوە' : 'Redo', () => run('redo')],
  ];
  return (
    <div className="rte">
      <div className="rte-bar">
        {tools.map((x, i) => x
          ? <button key={i} type="button" className="rte-btn" title={x[1]} aria-label={x[1]} onMouseDown={(e) => { e.preventDefault(); x[2](); }}><Icon name={x[0]} size={16} /></button>
          : <span key={i} className="rte-sep" />)}
        <span className="grow" />
        {extra}
      </div>
      {page !== undefined ? (
        <div className="rte-desk">
          <div className="rte-page" dir={dir}>
            {page}
            <div ref={box} className="rte-area lt-body" dir={dir} contentEditable suppressContentEditableWarning style={{ minHeight }}
              onInput={(e) => onValue((e.target as HTMLDivElement).innerHTML)} />
          </div>
        </div>
      ) : (
        <div
          ref={box}
          className="rte-area lt-body"
          dir={dir}
          contentEditable
          suppressContentEditableWarning
          style={{ minHeight }}
          onInput={(e) => onValue((e.target as HTMLDivElement).innerHTML)}
        />
      )}
    </div>
  );
}

/** Puts HTML at the cursor of the focused editor (fields in the template editor). */
export function insertHtmlAtCursor(doc: Document, html: string) {
  doc.execCommand('insertHTML', false, html);
}
