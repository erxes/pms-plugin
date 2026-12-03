import { useQuery } from '@tanstack/react-query';
import { useMoney } from 'erxes-ui';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { RoomSelect } from '@/rooms/components/RoomSelect.tsx';
import { RowInput, RowSelect } from '~/components/Panel.tsx';
import { ErrorText } from '~/components/Page.tsx';
import { FIELD_ICONS } from '~/lib/fieldIcons.ts';
import { orpc } from '~/orpc.ts';
import type { DayRange } from '~/components/DateRows.tsx';
import { count } from '@/reservations/utils/bookingValues.ts';
import { bookable, firstOffer } from '@/reservations/utils/offerSelection.ts';
import { namesOf } from '@/reservations/utils/options.ts';

const Occupancy = ({
  prefix,
  onAdults,
  onChildren,
}: {
  prefix: string;
  onAdults: (n: number) => void;
  onChildren: (n: number) => void;
}) => {
  const { t } = useTranslation('pms');
  const number = { icon: FIELD_ICONS.occupancy, type: 'number', max: 50 };

  return (
    <>
      <RowInput
        {...number}
        label={t('Adults')}
        name={`${prefix}adults`}
        min={1}
        required
        defaultValue={1}
        onChange={(e) => onAdults(count(e.target.value, 1))}
      />
      <RowInput
        {...number}
        label={t('Children')}
        name={`${prefix}children`}
        min={0}
        defaultValue={0}
        onChange={(e) => onChildren(count(e.target.value, 0))}
      />
    </>
  );
};

export const GroupRate = ({
  prefix,
  propertyId,
  dates,
}: {
  prefix: string;
  propertyId: string;
  dates: DayRange;
}) => {
  const { t } = useTranslation('pms');
  const money = useMoney();
  const [adults, setAdults] = useState(1);
  const [children, setChildren] = useState(0);
  const [selected, setSelected] = useState('');

  const availability = useQuery({
    ...orpc.availability.search.queryOptions({
      input: { propertyId, checkIn: dates.from, checkOut: dates.to, adults, children },
    }),
    enabled: dates.to > dates.from,
  });

  const items = (availability.data?.items ?? []).filter((item) =>
    item.offers.some((offer) => bookable(item, offer)),
  );

  const first = firstOffer(availability.data);
  const roomTypeIds = items.map((available) => available.roomType.id);

  const item =
    items.find((available) => available.roomType.id === selected) ??
    items.find((available) => available.roomType.id === first?.roomTypeId);

  const roomTypeId = item?.roomType.id;
  const offers = item?.offers.filter((offer) => bookable(item, offer)) ?? [];

  const rateNames = Object.fromEntries(
    offers.map((offer) => [
      offer.ratePlanId,
      `${offer.ratePlanName} · ${money(offer.price?.total ?? 0, availability.data?.currency ?? '')}`,
    ]),
  );

  return (
    <>
      <Occupancy prefix={prefix} onAdults={setAdults} onChildren={setChildren} />
      <RowSelect
        key={`${first?.roomTypeId ?? ''}:${roomTypeIds.join(',')}`}
        label={t('Room type')}
        icon={FIELD_ICONS.roomType}
        name={`${prefix}roomTypeId`}
        options={roomTypeIds}
        names={namesOf(items.map((row) => row.roomType))}
        loading={availability.isFetching && !availability.data}
        required
        defaultValue={roomTypeId}
        onChange={setSelected}
        hint={
          availability.data && !items.length
            ? t('no-rooms-free', 'No room fits right now.')
            : undefined
        }
      />
      <RowSelect
        key={`${roomTypeId}:${offers.map((offer) => offer.ratePlanId).join(',')}`}
        label={t('Rate plan')}
        icon={FIELD_ICONS.ratePlan}
        name={`${prefix}ratePlanId`}
        options={offers.map((offer) => offer.ratePlanId)}
        names={rateNames}
        required
        defaultValue={firstOffer(availability.data, roomTypeId)?.ratePlanId}
      />
      {roomTypeId && (
        <RoomSelect
          key={roomTypeId}
          name={`${prefix}roomId`}
          propertyId={propertyId}
          roomTypeId={roomTypeId}
          noneLabel={t('Assign later')}
        />
      )}
      <ErrorText error={availability.error} />
    </>
  );
};
