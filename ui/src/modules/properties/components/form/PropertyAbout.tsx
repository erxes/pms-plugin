import { PanelSection } from 'erxes-ui';
import { useTranslation } from 'react-i18next';
import { RowInput, RowTextarea } from '~/components/Panel.tsx';
import { FIELD_ICONS } from '~/lib/fieldIcons.ts';
import type { About } from '@/properties/types/form.ts';

export const PropertyAbout = ({
  property,
  hideDescription,
}: {
  property: About;
  hideDescription?: boolean;
}) => {
  const { t } = useTranslation('pms');

  return (
    <PanelSection title={t('About')} nested>
      <RowInput
        label={t('Amenities')}
        icon={FIELD_ICONS.amenities}
        name="amenities"
        hint={t('comma-separated', 'Separate with commas')}
        defaultValue={property.amenities.join(', ')}
      />
      {!hideDescription && (
        <RowTextarea
          label={t('Description')}
          icon={FIELD_ICONS.description}
          name="description"
          rows={2}
          defaultValue={property.description}
        />
      )}
      <RowTextarea
        label={t('Policies')}
        icon={FIELD_ICONS.note}
        name="policies"
        rows={2}
        defaultValue={property.policies}
      />
    </PanelSection>
  );
};
