import { IconBed, IconBuilding, IconTag } from '@tabler/icons-react';
import { useTranslation } from 'react-i18next';
import { DetailRow, DetailSection } from '~/components/Panel.tsx';
import { FIELD_ICONS } from '~/lib/fieldIcons.ts';
import { useLabel } from '~/lib/format.ts';
import type { ListingPack } from '@/channels/types/channel.ts';
import { roomTypeName } from '@/channels/utils/listingIssues.ts';

type Plan = ListingPack['ratePlans'][number];

const joined = (values: (string | number | null | undefined)[]) =>
  values.filter((value) => value !== null && value !== undefined && value !== '').join(', ');

const PropertyFacts = ({ property }: { property: ListingPack['property'] }) => {
  const { t } = useTranslation('pms');
  const valueName = useLabel();
  const located = property.latitude !== null && property.longitude !== null;

  return (
    <DetailSection title={property.name} icon={IconBuilding}>
      <DetailRow label={t('Type')} icon={FIELD_ICONS.type}>
        {valueName(property.type)}
      </DetailRow>
      <DetailRow label={t('Address')} icon={FIELD_ICONS.address}>
        {joined([property.address, property.city, property.region, property.postalCode])}
      </DetailRow>
      <DetailRow label={t('Country')} icon={FIELD_ICONS.country}>
        {property.country}
      </DetailRow>
      <DetailRow label={t('Map location')} icon={FIELD_ICONS.address}>
        {located && joined([property.latitude, property.longitude])}
      </DetailRow>
      <DetailRow label={t('Star rating')} icon={FIELD_ICONS.category}>
        {property.starRating}
      </DetailRow>
      <DetailRow label={t('Phone')} icon={FIELD_ICONS.phone}>
        {property.phone}
      </DetailRow>
      <DetailRow label={t('Email')} icon={FIELD_ICONS.email}>
        {property.email}
      </DetailRow>
      <DetailRow label={t('Check-in')} icon={FIELD_ICONS.time}>
        {property.checkInTime}
      </DetailRow>
      <DetailRow label={t('Check-out')} icon={FIELD_ICONS.time}>
        {property.checkOutTime}
      </DetailRow>
      <DetailRow label={t('Amenities')} icon={FIELD_ICONS.amenities}>
        {joined(property.amenities)}
      </DetailRow>
      <DetailRow label={t('Description')} icon={FIELD_ICONS.description}>
        {property.description}
      </DetailRow>
      <DetailRow label={t('Policies')} icon={FIELD_ICONS.note}>
        {property.policies}
      </DetailRow>
    </DetailSection>
  );
};

const RoomTypeFacts = ({ type }: { type: ListingPack['roomTypes'][number] }) => {
  const { t } = useTranslation('pms');

  return (
    <DetailSection title={type.name} icon={IconBed}>
      <DetailRow label={t('Rooms')} icon={FIELD_ICONS.room}>
        {type.rooms}
      </DetailRow>
      <DetailRow label={t('Max occupancy')} icon={FIELD_ICONS.occupancy}>
        {t('occupancy-limits', '{{adults}} adults, {{children}} children, {{total}} in all', {
          adults: type.maxAdults,
          children: type.maxChildren,
          total: type.maxOccupancy,
        })}
      </DetailRow>
      <DetailRow label={t('Beds')} icon={FIELD_ICONS.roomType}>
        {type.bedConfiguration}
      </DetailRow>
      <DetailRow label={t('Size')} icon={FIELD_ICONS.number}>
        {type.sizeSqm !== null && `${type.sizeSqm} m²`}
      </DetailRow>
      <DetailRow label={t('Images')} icon={FIELD_ICONS.document}>
        {type.photoIds.length}
      </DetailRow>
      <DetailRow label={t('Amenities')} icon={FIELD_ICONS.amenities}>
        {joined(type.amenities)}
      </DetailRow>
    </DetailSection>
  );
};

const usePolicyText = () => {
  const { t } = useTranslation('pms');

  return (plan: Plan) =>
    plan.cancellationPolicy.length
      ? plan.cancellationPolicy
          .map((tier) =>
            t('policy-tier', '{{penalty}}% within {{days}} days of arrival', {
              penalty: tier.penaltyPercent,
              days: tier.withinDays,
            }),
          )
          .join('; ')
      : t('Free cancellation');
};

const RatePlanFacts = ({ plan, pack }: { plan: Plan; pack: ListingPack }) => {
  const { t } = useTranslation('pms');
  const valueName = useLabel();
  const policy = usePolicyText();

  return (
    <DetailSection title={plan.name} icon={IconTag}>
      <DetailRow label={t('Room types')} icon={FIELD_ICONS.roomType}>
        {joined(plan.roomTypeIds.map((id) => roomTypeName(pack, id)))}
      </DetailRow>
      <DetailRow label={t('Meals')} icon={FIELD_ICONS.mealPlan}>
        {valueName(plan.mealPlan)}
      </DetailRow>
      <DetailRow label={t('Min stay')} icon={FIELD_ICONS.nights}>
        {plan.minStay}
      </DetailRow>
      <DetailRow label={t('Max stay')} icon={FIELD_ICONS.nights}>
        {plan.maxStay}
      </DetailRow>
      <DetailRow label={t('Deposit')} icon={FIELD_ICONS.percent}>
        {`${plan.depositPercent}%`}
      </DetailRow>
      <DetailRow label={t('Cancellation')} icon={FIELD_ICONS.note}>
        {policy(plan)}
      </DetailRow>
    </DetailSection>
  );
};

/** What the OTAs get of the property, to check before it sells or to copy into a sign-up. */
export const ListingPreview = ({ pack }: { pack: ListingPack }) => (
  <>
    <PropertyFacts property={pack.property} />
    {pack.roomTypes.map((type) => (
      <RoomTypeFacts key={type.id} type={type} />
    ))}
    {pack.ratePlans.map((plan) => (
      <RatePlanFacts key={plan.id} plan={plan} pack={pack} />
    ))}
  </>
);
