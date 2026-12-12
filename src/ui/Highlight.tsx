import { matchRanges } from '../lib/search';

/** A text with the parts that match the search words marked. */
export function Highlight({ text, q }: { text: string | null | undefined; q: string }) {
  if (!text) return null;
  const ranges = matchRanges(text, q);
  if (ranges.length === 0) return <>{text}</>;
  const parts: React.ReactNode[] = [];
  let at = 0;
  ranges.forEach(([from, to], i) => {
    if (from > at) parts.push(text.slice(at, from));
    parts.push(<mark key={i} className="hl">{text.slice(from, to)}</mark>);
    at = to;
  });
  if (at < text.length) parts.push(text.slice(at));
  return <>{parts}</>;
}
