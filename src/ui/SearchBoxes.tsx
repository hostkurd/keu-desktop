import type { ReactNode } from 'react';
import { api, type Page } from '../lib/api';
import { useI18n } from '../lib/i18n';
import type { BureauRef, EngineerRef, EngineerRow } from '../lib/types';
import { RecordSearch } from './RecordSearch';
import { Highlight } from './Highlight';
import { exactKeu, searchParams } from '../lib/search';

type Common = {
  label: ReactNode;
  value: number | null;
  required?: boolean;
  error?: string;
  hint?: string;
  suggest?: string | null;
  disabled?: boolean;
  fieldClass?: string;
};

/** Picks one engineer out of the whole register by name, KEU number or phone (server search). */
export function EngineerSearch({ shown, onValue, ...rest }: Common & {
  shown?: EngineerRef | null;
  onValue: (id: number | null, engineer: EngineerRef | null) => void;
}) {
  const { t } = useI18n();
  return (
    <RecordSearch<EngineerRow>
      {...rest}
      icon="users"
      queryKey="engineers"
      placeholder={t('searchEngineerPh')}
      typeHint={t('searchEngineerHint')}
      shown={shown && <><span className="ltr muted">{shown.keu_id}</span><span>{shown.full_name}</span></>}
      onPick={(e) => onValue(e ? e.id : null, e ? { keu_id: e.keu_id, full_name: e.full_name } : null)}
      search={(q) => api.get<Page<EngineerRow>>('/engineers', { ...searchParams(q, 'all'), per_page: 20, sort: 'full_name' }).then((r) => r.data)}
      item={(e, q) => (
        <>
          <span className="ltr" style={{ minWidth: 48, fontWeight: 600 }}>{e.keu_id === exactKeu(q, 'all') ? <mark className="hl">{e.keu_id}</mark> : e.keu_id}</span>
          <span className="grow"><Highlight text={e.full_name} q={q} /></span>
          {e.phone && <span className="muted small ltr"><Highlight text={e.phone} q={q.replace(/\s+/g, '')} /></span>}
          {e.deceased && <span className="chip mute">{t('deceased')}</span>}
        </>
      )}
    />
  );
}

type BureauHit = BureauRef & { owner: EngineerRef | null; owner_name: string | null; status_id: number };

/** Picks one bureau by name, number or owner (server search). */
export function BureauSearch({ shown, onValue, ...rest }: Common & {
  shown?: BureauRef | null;
  onValue: (id: number | null, bureau: BureauRef | null) => void;
}) {
  const { t } = useI18n();
  return (
    <RecordSearch<BureauHit>
      {...rest}
      icon="building"
      queryKey="bureaus"
      placeholder={t('searchBureauPh')}
      typeHint={t('searchBureauHint')}
      shown={shown && <><span className="ltr muted">{shown.keu_id}</span><span>{shown.name}</span></>}
      onPick={(b) => onValue(b ? b.id : null, b ? { id: b.id, keu_id: b.keu_id, name: b.name } : null)}
      search={(q) => api.get<Page<BureauHit>>('/bureaus', { q, per_page: 20, sort: 'name' }).then((r) => r.data)}
      item={(b) => (
        <>
          <span className="ltr" style={{ minWidth: 48, fontWeight: 600 }}>{b.keu_id}</span>
          <span className="grow">{b.name}</span>
          <span className="muted small">{b.owner?.full_name ?? b.owner_name}</span>
        </>
      )}
    />
  );
}
