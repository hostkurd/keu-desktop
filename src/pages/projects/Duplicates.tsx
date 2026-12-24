import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { api, type Single } from '../../lib/api';
import { useI18n } from '../../lib/i18n';
import type { Project, ProjectBrief } from '../../lib/types';
import { LoadFailed } from '../../ui/connection';
import { Button, Chip, Empty, Spinner } from '../../ui/controls';
import { Icon } from '../../ui/Icon';
import { Dialog, MessageBox } from '../../ui/popups';
import { BureauName, Code } from './common';
import { useProjectRefresh, useProjectSave } from './form';
import { useProjectDialog } from './ProjectDialog';
import { useProjectText } from './projectText';

type Pair = [ProjectBrief, ProjectBrief];
const keyOf = ([a, b]: Pair) => `${a.id}-${b.id}`;
/** The older record stays. */
const inOrder = ([a, b]: Pair): Pair => ((a.code.length - b.code.length || a.code.localeCompare(b.code, 'en')) < 0 ? [a, b] : [b, a]);

/** Records that may be the same project, imported once per bureau. Staff decide; nothing is joined by itself. */
export function Duplicates({ onClose }: { onClose: () => void }) {
  const { t, number } = useI18n();
  const p = useProjectText();
  const openProject = useProjectDialog();
  const refresh = useProjectRefresh();
  const { run, busy, failBox } = useProjectSave();
  // Answered pairs stay on screen with their answer until the window closes.
  const [answers, setAnswers] = useState<Record<string, 'joined' | 'different'>>({});
  const [joining, setJoining] = useState<Pair | null>(null);
  const pairs = useQuery({
    queryKey: ['project-duplicates'], queryFn: () => api.get<Single<Pair[]>>('/projects/duplicates').then((r) => r.data.map(inOrder)),
    gcTime: 0, staleTime: Infinity, refetchOnWindowFocus: false,
  });

  const join = async (pair: Pair) => {
    const done = await run(() => api.post<Single<Project>>(`/projects/${pair[0].id}/join`, { project_id: pair[1].id }));
    setJoining(null);
    if (!done) return;
    await refresh(done.data);
    setAnswers((a) => ({ ...a, [keyOf(pair)]: 'joined' }));
  };
  const different = async (pair: Pair) => {
    const done = await run(() => api.post(`/projects/${pair[0].id}/not-same`, { project_id: pair[1].id }).then(() => true));
    if (done) setAnswers((a) => ({ ...a, [keyOf(pair)]: 'different' }));
  };
  /** Joined records are gone: their other pairs cannot be answered any more. */
  const gone = new Set((pairs.data ?? []).filter((x) => answers[keyOf(x)] === 'joined').map((x) => x[1].id));

  const side = (x: ProjectBrief) => (
    <button type="button" className="p-side" disabled={gone.has(x.id)} onClick={() => openProject(x.id)}>
      <Code c={x.code} />
      <span className="col" style={{ gap: 2, minWidth: 0 }}>
        {x.works.length === 0 ? <span className="muted">{p('noWorks')}</span> : x.works.map((w) => <span key={w.id} className="small">{p(w.tax_kind)}: <BureauName b={w.bureau} /></span>)}
        <span className="muted small">{x.size_m2 && <><span className="ltr">{number(Number(x.size_m2))}</span> {p('sqm')} · </>}<span className="ltr">{x.start_date ?? x.created_at.slice(0, 10)}</span></span>
      </span>
    </button>
  );

  return (
    <Dialog title={p('dupTitle')} subtitle={p('dupHint')} icon="link" iconTone="violet" width={900} onClose={onClose}
      footer={<><span className="muted small">{p('dupAuto')}</span><span className="grow" /><Button variant="primary" onClick={onClose}>{p('close')}</Button></>}>
      {pairs.error && !pairs.data ? <LoadFailed error={pairs.error} onRetry={() => void pairs.refetch()} /> : pairs.isLoading ? <div className="empty"><Spinner /></div> : pairs.data?.length === 0 ? <Empty>{p('dupNone')}</Empty> : (
        <div className="col" style={{ gap: 12 }}>
          <p className="muted small" style={{ margin: 0 }}>{p('dupRule')}</p>
          {(pairs.data ?? []).map((pair) => {
            const [a, b] = pair;
            const answer = answers[keyOf(pair)];
            return (
              <div key={keyOf(pair)} className="p-pair">
                <div className="row">
                  <b className="grow">{a.name} · {a.owner_name}{a.location && ` · ${a.location}`}</b>
                  {answer === 'joined' && <Chip tone="ok">{p('joinedInto')} <span className="ltr">{a.code}</span></Chip>}
                  {answer === 'different' && <Chip>{p('areDifferent')}</Chip>}
                </div>
                <div className="row" style={{ gap: 10 }}>
                  {side(a)}<Icon name="link" size={16} className="muted" />{side(b)}
                  {!answer && !gone.has(a.id) && !gone.has(b.id) && (
                    <>
                      <Button size="sm" variant="primary" icon="link" disabled={busy} onClick={() => setJoining(pair)}>{p('same')}</Button>
                      <Button size="sm" disabled={busy} onClick={() => void different(pair)}>{p('different')}</Button>
                    </>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}
      {failBox}
      {joining && (
        <MessageBox kind="warning" title={p('joinTitle')} onClose={() => setJoining(null)}
          buttons={[{ label: p('joinYes'), primary: true, busy, onClick: () => void join(joining) }, { label: t('cancel'), focus: true, onClick: () => setJoining(null) }]}>
          <p><span dir="ltr"><Code c={joining[1].code} /> → <Code c={joining[0].code} /></span></p>
          <p>{p('joinText', { code: joining[0].code })}</p>
        </MessageBox>
      )}
    </Dialog>
  );
}
