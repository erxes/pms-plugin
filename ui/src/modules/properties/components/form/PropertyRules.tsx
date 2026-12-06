import { PanelSection } from 'erxes-ui';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';
import { DetailRow } from '~/components/Panel.tsx';
import { FIELD_ICONS } from '~/lib/fieldIcons.ts';
import { PROPERTY_QUERY } from '~/lib/property.tsx';
import { useSettings } from '~/lib/settings.ts';

/** The rules this property works by, read from its settings, linked to where they are changed. */
export const PropertyRules = ({ propertyId }: { propertyId: string }) => {
  const { t } = useTranslation('pms');
  const { data } = useSettings(propertyId);

  const yesNo = (value: boolean | undefined) =>
    value === undefined ? '' : value ? t('Yes') : t('No');

  return (
    <PanelSection title={t('Rules')} nested>
      <p className="text-xs text-muted-foreground">
        {t('property-rules-hint', "Change this property's rules in Settings.")}{' '}
        <Link
          to={`/pms/settings/arrivals?${PROPERTY_QUERY}=${propertyId}`}
          className="text-primary underline"
        >
          {t('Settings')}
        </Link>
      </p>
      <DetailRow label={t('Check-in')} icon={FIELD_ICONS.time}>
        {data?.checkInTime}
      </DetailRow>
      <DetailRow label={t('Check-out')} icon={FIELD_ICONS.time}>
        {data?.checkOutTime}
      </DetailRow>
      <DetailRow label={t('Hold for')} icon={FIELD_ICONS.time}>
        {data && `${data.holdMinutes} ${t('min')}`}
      </DetailRow>
      <DetailRow label={t('Tax')} icon={FIELD_ICONS.percent}>
        {data && `${data.taxPercent}%`}
      </DetailRow>
      <DetailRow label={t('Tax included')} icon={FIELD_ICONS.percent}>
        {yesNo(data?.taxIncluded)}
      </DetailRow>
      <DetailRow label={t('Inspection')} icon={FIELD_ICONS.amenities}>
        {yesNo(data?.requireInspection)}
      </DetailRow>
    </PanelSection>
  );
};
