import { useI18n, type Key } from '../lib/i18n';
import { useDocument } from '../shell/docs';
import { Ribbon, RibbonButton, RibbonGroup } from '../shell/ribbon';
import { Icon, type IconName } from '../ui/Icon';

/** A part of the app that comes in a later stage. */
export function ComingSoon({ title, icon }: { title: Key; icon: IconName }) {
  const { t } = useI18n();
  useDocument(t(title), icon);
  return (
    <div className="grow col" style={{ alignItems: 'center', justifyContent: 'center', gap: 12, color: 'var(--muted)' }}>
      <Ribbon>
        <RibbonGroup label={t(title)}>
          <RibbonButton icon={icon} label={t(title)} disabled />
        </RibbonGroup>
      </Ribbon>
      <Icon name={icon} size={48} />
      <span style={{ fontSize: 16, fontWeight: 600, color: 'var(--text)' }}>{t(title)}</span>
      <span>{t('comingSoon')}</span>
    </div>
  );
}
