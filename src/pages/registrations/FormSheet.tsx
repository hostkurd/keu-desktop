import qrcode from 'qrcode-generator';
import { useLookups } from '../../lib/lookups';
import type { FormNames, Registration } from './api';

const d = (x: string | null) => (x ? x.slice(0, 10).split('-').join(' / ') : '');
function Qr({ text }: { text: string }) {
  const q = qrcode(0, 'M');
  q.addData(text);
  q.make();
  return <span className="rf-qr" dangerouslySetInnerHTML={{ __html: q.createSvgTag({ cellSize: 3, margin: 0, scalable: true }) }} />;
}

/** The union's paper form (داوای ئەندامێتی), same order and wording, filled in. Always Kurdish. */
export function FormSheet({ r, photo, names }: { r: Registration; photo: string | null; names?: FormNames }) {
  const L = useLookups();
  const ku = (type: 'fields' | 'engineer-ranks' | 'branches' | 'education-levels', id: number | null) => L.list(type).find((x) => x.id === id)?.name_ku ?? '';
  const levels = L.list('education-levels');
  // Line 8 is the highest degree (the list goes from the lowest to the highest).
  const highest = r.degrees.reduce<number | null>((top, x) => (levels.findIndex((l) => l.id === x.education_level_id) > levels.findIndex((l) => l.id === top) ? x.education_level_id : top), null);
  const F = ({ n, k, v, ltr, long }: { n: number; k: string; v: string | number | null; ltr?: boolean; long?: boolean }) => <div className={long ? 'rf-f long' : 'rf-f'}><i>{n}-</i><span>{k} :</span><b dir={ltr ? 'ltr' : undefined}>{v}</b></div>;
  const nums = (kind: string) => {
    const list = r.papers.filter((x) => x.kind === kind && x.doc_no);
    return list.map((x, i) => <span key={i}>{i > 0 && ' ، '}{list.length > 1 && x.note && `${x.note} `}<b>{x.doc_no}</b> {x.doc_date && <bdi dir="ltr">( {d(x.doc_date)} )</bdi>}</span>);
  };
  // The settings may hold the name with its title; the form prints the title itself.
  const signer = (name?: string | null) => <b>ئەندازیار / {name?.replace(/^ئەندازیار\s*[/:.]?\s+/, '') || '……………………'}</b>;
  return (
    <div className="rf" dir="rtl" lang="ku">
      <div className="rf-top">
        <div className="rf-org"><div>یەکێتی ئەندازیارانی کوردستان</div><div>لقی / {ku('branches', r.branch_id)}</div></div>
        <div className="rf-title">داوای ئەندامێتی</div>
        <div className="rf-photo">{photo && <img src={photo} alt="" />}</div>
      </div>
      <div className="rf-line"><span>تایبەت بە کۆمیتەی باڵا</span><span>ژمارەی ئەندامێتی : <u className="rf-blank" /></span><span>بەروار : <bdi dir="ltr">{new Date().getFullYear()} / &nbsp;&nbsp;&nbsp;&nbsp;&nbsp;/ &nbsp;&nbsp;&nbsp;&nbsp;</bdi></span></div>
      <div className="rf-cols">
        <div><F n={1} k="ناوی چواری" v={r.full_name} /><F n={2} k="پسپۆڕی" v={ku('fields', r.field_id)} /><F n={3} k="پلەی ئەندازیاری" v={ku('engineer-ranks', r.rank_id)} /><F n={4} k="مێژووی لەدایکبوون" v={r.birth_year} /><F n={5} k="ناو بە ئینگلیزی" v={r.name_en} ltr long={(r.name_en?.length ?? 0) > 24} /></div>
        <div><F n={6} k="ناونیشانی ماڵ" v={r.address} /><F n={7} k="ناونیشانی فەرمانگە" v={r.work_address} /><F n={8} k="پلەی خوێندن" v={ku('education-levels', highest)} /><F n={9} k="گروپی خوێن" v={r.blood_group} ltr /><F n={10} k="ژمارەی مۆبایل" v={r.phone} ltr /></div>
      </div>
      <table className="rf-table"><thead><tr><th>پلەی خوێندن</th><th>بەش</th><th>ساڵی دەرچوون</th><th>کۆلێژ / زانکۆ</th><th>وڵات</th></tr></thead>
        <tbody>{Array.from({ length: Math.max(3, r.degrees.length) }, (_, i) => { const x = r.degrees[i]; return <tr key={i}><td>{i + 1}- {x ? ku('education-levels', x.education_level_id) : ''}</td><td>{x?.department}</td><td>{x?.graduation_year}</td><td>{x?.university}</td><td>{x?.country}</td></tr>; })}</tbody></table>
      <div className="rf-more">
        <div><i>11-</i> ژمارە و بەرواری دەرچوونی پێناسەی نەقابەی ئەندازیارانی عێراق : {nums('iraq')}</div>
        <div><i>12-</i> بەڵگەنامەی دەرچوون : {nums('cert')}</div>
        <div><i>13-</i> بەروار و ژمارەی پسوولە : {nums('receipt')}</div>
      </div>
      <p className="rf-pledge">پەیمان ئەدەم کە ئەو زانیاریانەی سەرەوە ڕاست و دروستن، وە بەڵێن ئەدەم کە بەپێی پەیڕەو و پرۆگرامی یەکێتی ئەندازیارانی کوردستان ڕەفتار بکەم.</p>
      <div className="rf-line sign"><span>ناو : <b>{r.full_name}</b></span><span>ئیمزا :</span><span>بەروار : <bdi dir="ltr">{d(r.created_at)}</bdi></span></div>
      <div className="rf-notes"><span>تێبینی کۆمیتەی باڵا :</span><u /><u /><u /><u /></div>
      <div className="rf-sign"><div><b>سکرتێر</b>{signer(names?.secretary)}</div><div><b>سەرۆکی یەکێتی ئەندازیاران</b>{signer(names?.president)}</div></div>
      <div className="rf-foot"><Qr text={r.check_url ?? 'KEU-REG:' + r.form_no} /><span className="ltr">{r.form_no}</span></div>
    </div>
  );
}
