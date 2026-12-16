import { useMemo, useRef, useState } from 'react';
import { ApiError, api, type Single } from '../../lib/api';
import { useAuth } from '../../lib/auth';
import { useI18n } from '../../lib/i18n';
import { Button, Checkbox, Chip, Empty, Spinner } from '../../ui/controls';
import { DataTable, type Column } from '../../ui/DataTable';
import { Icon } from '../../ui/Icon';
import { Stat } from '../../ui/layout';
import { Dialog, MessageBox } from '../../ui/popups';
import { TypePicker } from './Capture';
import { guessType, sizeText, uploadOne, type Owner } from './docs';

/**
 * Importing old documents kept on a computer. The chosen folder holds one
 * subfolder per engineer (or bureau) named by its KEU number; every file in
 * it (sub-subfolders too) is uploaded to that owner's S3 folder and saved as
 * a document. Files already uploaded (same name and size) are skipped, so a
 * stopped import can simply be run again.
 */

type Match = { no: number; id: number; name: string; files: { name: string; size: number }[] };
type Folder = {
  folder: string; no: number | null; match: Match | null;
  files: File[]; todo: File[]; skipped: number; bytes: number;
  done: number; failed: number; state: 'ready' | 'nothing' | 'unknown' | 'notnum' | 'wait' | 'up' | 'done' | 'bad';
};

/** Windows and Office leftovers that are never documents: thumbnail caches, folder settings, shortcuts, temp and lock files. */
const IGNORED = /^(thumbs\.db|ehthumbs(_vista)?\.db|desktop\.ini|\.ds_store|~\$.*|.*\.(lnk|tmp|db|ini|url))$/i;
const POOL = 3;

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/**
 * The server allows a set number of requests a minute (429) and S3 or the
 * network can fail for a moment: wait and try the same file again (up to
 * 2 minutes for 429, 3 tries for the rest) instead of counting it as failed.
 */
async function withRetry<T>(send: () => Promise<T>, waiting: (on: boolean) => void, stopped: () => boolean): Promise<T> {
  for (let attempt = 1; ; attempt++) {
    try {
      const result = await send();
      waiting(false);
      return result;
    } catch (err) {
      const status = err instanceof ApiError ? err.status : 0;
      const busy = status === 429;
      const passing = status === 0 || status >= 500;
      if (stopped() || (!busy && !passing) || (busy && attempt > 12) || (passing && attempt >= 3)) { waiting(false); throw err; }
      waiting(busy);
      await sleep(busy ? 10_000 : 2_000 * attempt);
    }
  }
}

const baseName = (n: string) => n.replace(/\.[^.]+$/, '');
const fileDate = (f: File) => new Date(f.lastModified).toISOString().slice(0, 19).replace('T', ' ');

type ImportOwner = Exclude<Owner, 'project'>;

/**
 * One importer for engineers and bureaus (File menu > Documents import): a
 * tab for each, shown when the user may upload documents for it. Changing
 * tab starts over; it is locked while files are uploading.
 */
export function ImportFolderDialog({ owner: first, onClose }: { owner?: ImportOwner; onClose: () => void }) {
  const { t, number } = useI18n();
  const { can } = useAuth();
  const allowed = (['engineer', 'bureau'] as const).filter((o) => can(o === 'engineer' ? 'documents.engineers.upload' : 'documents.bureaus.upload'));
  const [owner, setOwner] = useState<ImportOwner>(first ?? allowed[0] ?? 'engineer');
  const input = useRef<HTMLInputElement>(null);
  const [root, setRoot] = useState('');
  const [folders, setFolders] = useState<Folder[] | null>(null);
  const [checking, setChecking] = useState(false);
  const [type, setType] = useState('');
  const [keepDate, setKeepDate] = useState(true);
  const [phase, setPhase] = useState<'pick' | 'check' | 'run' | 'paused' | 'done'>('pick');
  const [current, setCurrent] = useState('');
  const [errors, setErrors] = useState<{ folder: string; file: string; error: string }[]>([]);
  const [askStop, setAskStop] = useState(false);
  const [waiting, setWaiting] = useState(false);
  const [showErrors, setShowErrors] = useState(false);
  const control = useRef({ pause: false, stop: false });
  /** Files saved in this window, so Retry and a second Start send only the rest. */
  const finished = useRef(new Set<File>());
  const ownerWord = owner === 'engineer' ? t('engineer') : t('bureau');

  const pick = async (list: FileList | null) => {
    if (!list || list.length === 0) return;
    const groups = new Map<string, File[]>();
    let top = '';
    for (const f of Array.from(list)) {
      const parts = (f.webkitRelativePath || f.name).split('/');
      top = parts[0];
      // Empty files (0 bytes) have nothing to keep.
      if (parts.length < 3 || IGNORED.test(f.name) || f.name.startsWith('.') || f.size === 0) continue;
      const g = groups.get(parts[1]) ?? [];
      g.push(f);
      groups.set(parts[1], g);
    }
    setRoot(top);
    setChecking(true);
    setPhase('check');
    const numbers = [...groups.keys()].filter((k) => /^\d+$/.test(k)).map(Number);
    const found = new Map<number, Match>();
    for (let i = 0; i < numbers.length; i += 500) {
      const r = await api.post<Single<Match[]>>('/documents/import/match', { owner, numbers: numbers.slice(i, i + 500) });
      r.data.forEach((m) => found.set(m.no, m));
    }
    const rows: Folder[] = [...groups.entries()].map(([folder, files]): Folder => {
      const no = /^\d+$/.test(folder) ? Number(folder) : null;
      const match = no === null ? null : found.get(no) ?? null;
      const have = new Set((match?.files ?? []).map((x) => `${x.name.toLowerCase()}|${x.size}`));
      files.sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }));
      const todo = files.filter((f) => !have.has(`${f.name.toLowerCase()}|${f.size}`));
      return {
        folder, no, match, files, todo, skipped: files.length - todo.length, bytes: todo.reduce((s, f) => s + f.size, 0), done: 0, failed: 0,
        state: no === null ? 'notnum' : !match ? 'unknown' : todo.length === 0 ? 'nothing' : 'ready',
      };
    }).sort((a, b) => (a.no ?? Infinity) - (b.no ?? Infinity) || a.folder.localeCompare(b.folder));
    finished.current = new Set();
    setErrors([]);
    setFolders(rows);
    setChecking(false);
  };

  const sum = useMemo(() => {
    const s = { folders: 0, files: 0, bytes: 0, ready: 0, readyFiles: 0, skipped: 0, problems: 0, done: 0, failed: 0, total: 0 };
    for (const f of folders ?? []) {
      s.folders++; s.files += f.files.length; s.skipped += f.skipped; s.done += f.done; s.failed += f.failed;
      if (f.match && f.todo.length) { s.ready++; s.readyFiles += f.todo.length; s.bytes += f.bytes; }
      if (!f.match) s.problems++;
    }
    s.total = s.readyFiles;
    return s;
  }, [folders]);

  const patch = (folder: string, change: (f: Folder) => Partial<Folder>) =>
    setFolders((all) => all && all.map((f) => (f.folder === folder ? { ...f, ...change(f) } : f)));

  const run = async () => {
    if (!folders) return;
    control.current = { pause: false, stop: false };
    setPhase('run');
    const jobs: { f: Folder; file: File }[] = [];
    for (const f of folders) if (f.match) f.todo.forEach((file) => { if (!finished.current.has(file)) jobs.push({ f, file }); });
    let next = 0;
    const worker = async () => {
      while (next < jobs.length) {
        while (control.current.pause && !control.current.stop) await new Promise((r) => setTimeout(r, 300));
        if (control.current.stop) return;
        const { f, file } = jobs[next++];
        patch(f.folder, () => ({ state: 'up' }));
        setCurrent(`${f.folder} · ${file.name}`);
        try {
          await withRetry(() => uploadOne({ owner, id: f.match!.id }, { name: file.name, type: file.type || guessType(file.name), data: file }, {
            title: baseName(file.name), category_id: type ? Number(type) : null, note: null,
            file_date: keepDate ? fileDate(file) : null, guess_type: !type,
          }), setWaiting, () => control.current.stop);
          finished.current.add(file);
          patch(f.folder, (x) => ({ done: x.done + 1, state: x.done + 1 + x.failed >= x.todo.length ? (x.failed ? 'bad' : 'done') : 'up' }));
        } catch (err) {
          setErrors((e) => [...e, { folder: f.folder, file: file.webkitRelativePath || file.name, error: err instanceof Error ? err.message : String(err) }]);
          patch(f.folder, (x) => ({ failed: x.failed + 1, state: x.done + x.failed + 1 >= x.todo.length ? 'bad' : 'up' }));
        }
      }
    };
    await Promise.all(Array.from({ length: POOL }, worker));
    setCurrent('');
    setPhase('done');
  };

  /** Sends the failed files again (everything not saved yet). */
  const retryFailed = async () => {
    setErrors([]);
    setFolders((all) => all && all.map((f) => (f.failed ? { ...f, failed: 0, state: 'up' } : f)));
    await sleep(0);
    void run();
  };

  const pause = () => { control.current.pause = !control.current.pause; setPhase(control.current.pause ? 'paused' : 'run'); };
  const running = phase === 'run' || phase === 'paused';
  const pct = sum.total ? Math.round(((sum.done + sum.failed) / sum.total) * 100) : 0;

  const stateChip = (f: Folder) => {
    switch (f.state) {
      case 'ready': return <Chip tone="info">{t('imReady')}</Chip>;
      case 'nothing': return <Chip tone="ok">{t('imAllThere')}</Chip>;
      case 'unknown': return <Chip tone="bad">{owner === 'engineer' ? t('imNoEngineer') : t('imNoBureau')}</Chip>;
      case 'notnum': return <Chip tone="warn">{t('imNotNumber')}</Chip>;
      case 'wait': return <Chip tone="mute">{t('imWaiting')}</Chip>;
      case 'up': return <Chip tone="info">{t('imUploading')} {number(f.done)}/{number(f.todo.length)}</Chip>;
      case 'done': return <Chip tone="ok">{t('imDone')}</Chip>;
      case 'bad': return <Chip tone="bad">{number(f.failed)} {t('imFailed')}</Chip>;
    }
  };
  const columns: Column<Folder>[] = [
    { key: 'folder', label: t('imFolder'), width: '12%', bold: true, render: (f) => <span className="row" style={{ gap: 6 }}><Icon name="folder" size={15} className="c-amber" /><span className="ltr">{f.folder}</span></span> },
    { key: 'owner', label: ownerWord, width: '32%', render: (f) => (f.match ? f.match.name : <span className="muted">—</span>) },
    { key: 'files', label: t('imFiles'), width: '10%', ltr: true, render: (f) => number(f.files.length) },
    { key: 'new', label: t('imToUpload'), width: '12%', ltr: true, render: (f) => (f.match ? <b>{number(f.todo.length)}</b> : <span className="muted">—</span>) },
    { key: 'there', label: t('imAlready'), width: '12%', ltr: true, render: (f) => (f.skipped ? number(f.skipped) : <span className="muted">0</span>) },
    { key: 'size', label: t('dmSize'), width: '10%', ltr: true, render: (f) => sizeText(f.bytes) },
    { key: 'state', label: t('status'), width: '12%', render: stateChip },
  ];

  return (
    <Dialog className="im-dialog" icon="import" iconTone="blue" width={Math.min(1100, window.innerWidth - 80)} height={Math.min(780, window.innerHeight - 100)}
      title={t('imTitle')} subtitle={t('imSubtitle')} closeOnOverlay={false}
      onClose={() => (running ? setAskStop(true) : onClose())}
      footer={<>
        {phase === 'check' && !checking && <Button icon="folder" onClick={() => input.current?.click()}>{t('imOtherFolder')}</Button>}
        {phase === 'done' && errors.length > 0 && <Button icon="alert" onClick={() => setShowErrors(true)}>{number(errors.length)} {t('imFailed')}</Button>}
        {phase === 'done' && sum.done < sum.total && <Button icon="refresh" onClick={() => void retryFailed()}>{errors.length ? t('imRetryFailed') : t('imContinue')}</Button>}
        <span className="grow" />
        {running && <Button icon={phase === 'paused' ? 'next' : 'pause'} onClick={pause}>{phase === 'paused' ? t('imResume') : t('imPause')}</Button>}
        {running && <Button icon="x" onClick={() => setAskStop(true)}>{t('imStop')}</Button>}
        {phase === 'check' && <Button variant="primary" icon="upload" disabled={checking || sum.readyFiles === 0} onClick={() => void run()}>{t('imStart')} ({number(sum.readyFiles)})</Button>}
        {!running && <Button onClick={onClose}>{t('close')}</Button>}
      </>}>
      <div className="im-tabs" role="tablist">
        {allowed.map((o) => (
          <button key={o} type="button" role="tab" aria-selected={owner === o} className={owner === o ? 'on' : ''} disabled={running && owner !== o}
            onClick={() => { if (owner === o || running) return; setOwner(o); setFolders(null); setRoot(''); setType(''); setErrors([]); finished.current.clear(); setPhase('pick'); }}>
            <Icon name={o === 'engineer' ? 'users' : 'building'} size={16} />{o === 'engineer' ? t('engineers') : t('bureaus')}
          </button>
        ))}
      </div>
      <input ref={input} type="file" hidden multiple {...{ webkitdirectory: '' }} onChange={(e) => { void pick(e.target.files); e.target.value = ''; }} />
      {phase === 'pick' ? (
        <div className="im-pick">
          <div className="im-drop">
            <Icon name="folder" size={46} className="c-amber" />
            <b>{t('imPickTitle')}</b>
            <span className="muted">{owner === 'engineer' ? t('imPickHintEngs') : t('imPickHintBureaus')}</span>
            <pre className="im-tree ltr">{`${owner === 'engineer' ? 'Engs Data' : 'Bureaus Data'}\\\n ├─ 1124\\   scan1.jpg, scan2.jpg …\n ├─ 7413\\   form.pdf …\n └─ 8209\\   …`}</pre>
            <Button variant="primary" icon="folder" onClick={() => input.current?.click()}>{t('imChoose')}</Button>
          </div>
          <div className="im-opts">
            <div className="pane-title">{t('imOptions')}</div>
            <TypePicker owner={owner} value={type} onValue={setType} />
            <div className="muted small">{t('imTypeHint')}</div>
            <Checkbox checked={keepDate} onValue={setKeepDate} label={t('imKeepDate')} />
            <div className="im-note"><Icon name="info" size={15} className="c-blue" /><span>{t('imSkipNote')}</span></div>
          </div>
        </div>
      ) : (
        <div className="col" style={{ height: '100%', minHeight: 0, gap: 12 }}>
          <div className="row im-root"><Icon name="folder" size={16} className="c-amber" /><b className="ltr">{root}</b><span className="muted small">→ {owner === 'engineer' ? 'Engs' : 'Bureaus'}/&#123;KEU&#125;/</span></div>
          {checking ? <Spinner /> : (<>
            <div className="stats im-stats">
              <Stat icon="folder" tone="amber" label={t('imFolders')} value={number(sum.folders)} sub={`${number(sum.files)} ${t('filesWord')}`} />
              <Stat icon="upload" tone="blue" label={t('imToUpload')} value={number(sum.readyFiles)} sub={sizeText(sum.bytes)} />
              <Stat icon="check" tone="green" label={t('imAlready')} value={number(sum.skipped)} sub={t('imSkipped')} />
              <Stat icon="alert" tone="red" label={t('imProblems')} value={number(sum.problems)} sub={t('imProblemsSub')} />
            </div>
            {phase !== 'check' && (
              <div className="im-progress">
                <div className="row"><b>{phase === 'done' ? t('imFinished') : phase === 'paused' ? t('imPaused') : t('imUploading')}</b>{waiting && phase === 'run' && <Chip tone="warn">{t('imServerBusy')}</Chip>}<span className="grow" /><span className="ltr">{number(sum.done + sum.failed)} / {number(sum.total)} · {pct}%</span></div>
                <div className="fm-bar big"><span className={phase === 'done' ? (sum.failed ? 'bad' : 'ok') : phase === 'paused' ? '' : 'run'} style={{ width: `${pct}%` }} /></div>
                <div className="muted small ltr ellipsis">{current || ' '}</div>
              </div>
            )}
            {folders && folders.length === 0 ? <Empty>{t('imNoFolders')}</Empty> : (
              <div className="im-table">
                <DataTable columns={columns} rows={folders ?? []} rowKey={(f) => f.folder} label={t('imFolders')} dim={(f) => !f.match} />
              </div>
            )}
          </>)}
        </div>
      )}
      {showErrors && (
        <Dialog icon="alert" iconTone="red" title={`${number(errors.length)} ${t('imFailed')}`} width={760} height={480} onClose={() => setShowErrors(false)}
          footer={<><span className="grow" /><Button variant="primary" onClick={() => setShowErrors(false)}>{t('close')}</Button></>}>
          <div className="im-table">
            <DataTable rows={errors} rowKey={(e) => e.file} label={t('imFailed')} columns={[
              { key: 'folder', label: t('imFolder'), width: '14%', render: (e) => <span className="ltr">{e.folder}</span> },
              { key: 'file', label: t('csName'), width: '40%', render: (e) => <span className="ltr ellipsis">{e.file}</span> },
              { key: 'error', label: t('imReason'), width: '46%', render: (e) => <span className="c-red">{e.error}</span> },
            ]} />
          </div>
        </Dialog>
      )}
      {askStop && (
        <MessageBox kind="question" title={t('imStop')} heading={t('imStopAsk')} onClose={() => setAskStop(false)}
          buttons={[
            { label: t('imStop'), primary: true, onClick: () => { control.current.stop = true; setAskStop(false); } },
            { label: t('cancel'), onClick: () => setAskStop(false) },
          ]}>{t('imStopHint')}</MessageBox>
      )}
    </Dialog>
  );
}
