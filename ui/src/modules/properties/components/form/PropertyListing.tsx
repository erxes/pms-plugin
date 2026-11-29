import { PanelSection } from 'erxes-ui';
import { useTranslation } from 'react-i18next';
import { RowInput, RowSelect } from '~/components/Panel.tsx';
import { FIELD_ICONS } from '~/lib/fieldIcons.ts';
import type { Listing } from '@/properties/types/form.ts';
import { STAR_RATINGS } from '@/properties/utils/listingValues.ts';

/** What booking sites such as Trip.com show besides the contact details. */
export const PropertyListing = ({ property }: { property: Listing }) => {
  const { t } = useTranslation('pms');

  const stars = Object.fromEntries(
    STAR_RATINGS.map((value) => [
      value,
      value === 'none'
        ? t('Not rated')
        : t('star-count', { defaultValue: '{{count}} stars', count: Number(value) }),
    ]),
  );

  return (
    <PanelSection title={t('Location and rating')} nested>
      <RowSelect
        label={t('Star rating')}
        icon={FIELD_ICONS.rating}
        hint={t('star-rating-hint', 'The official rating. Not rated when it has none')}
        name="starRating"
        options={STAR_RATINGS}
        names={stars}
        defaultValue={property.starRating ? String(property.starRating) : 'none'}
      />
      <RowInput
        label={t('Latitude')}
        icon={FIELD_ICONS.latitude}
        hint={t('latitude-hint', 'From a map pin, -90 to 90')}
        name="latitude"
        type="number"
        min={-90}
        max={90}
        step="any"
        unit="°"
        defaultValue={property.latitude ?? undefined}
      />
      <RowInput
        label={t('Longitude')}
        icon={FIELD_ICONS.longitude}
        hint={t('longitude-hint', 'From a map pin, -180 to 180')}
        name="longitude"
        type="number"
        min={-180}
        max={180}
        step="any"
        unit="°"
        defaultValue={property.longitude ?? undefined}
      />
    </PanelSection>
  );
};
