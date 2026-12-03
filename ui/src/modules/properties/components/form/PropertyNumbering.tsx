import { PanelSection } from 'erxes-ui';
import { useTranslation } from 'react-i18next';
import { RowInput } from '~/components/Panel.tsx';
import type { Property } from '~/lib/api.ts';
import { FIELD_ICONS } from '~/lib/fieldIcons.ts';
import { PolicySource } from './PolicySource.tsx';

export const PropertyNumbering = ({ property }: { property: Property }) => {
  const { t } = useTranslation('pms');
  const { values, sources } = property.policy;

  const fields = {
    reservationPrefix: t('Reservations'),
    folioPrefix: t('Folios'),
    maintenancePrefix: t('Maintenance orders'),
    checkPrefix: t('Restaurant checks'),
  } as const;

  const prefixes = [
    'reservationPrefix',
    'folioPrefix',
    'maintenancePrefix',
    'checkPrefix',
  ] as const;

  return (
    <PanelSection title={t('Numbering')} nested>
      <p className="text-xs text-muted-foreground">
        {t(
          'property-numbering-hint',
          'Clear a prefix to follow the workspace default. Properties share the number sequence. Existing numbers stay as they are.',
        )}
      </p>
      {prefixes.map((name) => (
        <RowInput
          key={name}
          label={fields[name]}
          name={name}
          icon={FIELD_ICONS.code}
          defaultValue={property[name] ?? ''}
          maxLength={10}
          pattern="[A-Za-z0-9]{1,10}"
          spellCheck={false}
          autoCapitalize="characters"
          hint={<PolicySource source={sources[name]} value={values[name]} />}
        />
      ))}
    </PanelSection>
  );
};
