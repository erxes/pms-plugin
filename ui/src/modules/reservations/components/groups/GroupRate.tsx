import { useQuery } from '@tanstack/react-query';
import { useMoneyText } from '~/lib/money.ts';
import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { RowInput, RowSelect } from '~/components/Panel.tsx';
import { ErrorText } from '~/components/Page.tsx';
import { FIELD_ICONS } from '~/lib/fieldIcons.ts';
import type { Outputs } from '~/lib/api.ts';
import { orpc } from '~/orpc.ts';
import { refetchAtHoldChange } from '~/lib/holdChange.ts';
import type { DayRange } from '~/components/DateRows.tsx';
import { count } from '@/reservations/utils/bookingValues.ts';
import { bookable, firstOffer } from '@/reservations/utils/offerSelection.ts';
import { typesLeftOf } from '@/reservations/utils/groupLines.ts';
import type { GroupQuote } from '@/reservations/types/groups.ts';
import type { RoomPlan } from '@/reservations/utils/groupRoomPlan.ts';

const Occupancy = ({
  prefix,
  room,
  onOccupancy,
}: Pick<GroupRateProps, 'prefix' | 'room' | 'onOccupancy'>) => {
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
        defaultValue={room.adults}
        onChange={(e) => onOccupancy(count(e.target.value, 1), room.children)}
      />
      <RowInput
        {...number}
        label={t('Children')}
        name={`${prefix}children`}
        min={0}
        defaultValue={room.children}
        onChange={(e) => onOccupancy(room.adults, count(e.target.value, 0))}
      />
    </>
  );
};

interface GroupRateProps {
  prefix: string;
  propertyId: string;
  dates: DayRange;
  room: RoomPlan & { children: number };
  onOccupancy: (adults: number, children: number) => void;
  onQuote: (id: string, quote?: GroupQuote) => void;
  /** Rooms of each type the draft's other lines take: a type with none left is not offered. */
  taken?: Record<string, number>;
  /** The type the line shows now, picked or defaulted: it stays on offer while the line keeps it. */
  shownTypeId?: string;
}

interface Offered {
  ratePlanName: string;
  depositPercent: number;
  price: { total: number } | null;
}

const useReportedQuote = (
  prefix: string,
  onQuote: GroupRateProps['onQuote'],
  roomType?: { id: string; name: string; available: number },
  offer?: Offered,
  currency?: string,
) => {
  const id = roomType?.id;
  const name = roomType?.name;
  const available = roomType?.available;
  const ratePlan = offer?.ratePlanName;
  const amount = offer?.price?.total;
  const depositPercent = offer?.depositPercent;

  useEffect(() => {
    onQuote(
      prefix,
      id &&
        name &&
        available !== undefined &&
        ratePlan !== undefined &&
        amount !== undefined &&
        depositPercent !== undefined &&
        currency
        ? { roomTypeId: id, roomType: name, ratePlan, amount, currency, depositPercent, available }
        : undefined,
    );
  }, [prefix, onQuote, id, name, available, ratePlan, amount, currency, depositPercent]);
};

const useAvailableRoom = (propertyId: string, dates: DayRange, adults: number, children: number) =>
  useQuery({
    ...orpc.availability.search.queryOptions({
      input: { propertyId, checkIn: dates.from, checkOut: dates.to, adults, children },
    }),
    enabled: dates.to > dates.from,
    refetchInterval: refetchAtHoldChange,
  });

type Searched = Outputs['availability']['search'];

/** The bookable room types the other lines left rooms of, named with the rooms left. */
const useTypesLeft = (
  data: Searched | undefined,
  taken: Record<string, number>,
  own: string | undefined,
) => {
  const { t } = useTranslation('pms');

  const items = typesLeftOf(
    (data?.items ?? []).filter((item) => item.offers.some((offer) => bookable(item, offer))),
    taken,
    own,
  );

  const names = Object.fromEntries(
    items.map(({ roomType, left }) => [
      roomType.id,
      left > 0
        ? t('room-type-left', '{{name}} · {{count}} left', { name: roomType.name, count: left })
        : roomType.name,
    ]),
  );

  return { items, names };
};

export const GroupRate = ({
  prefix,
  propertyId,
  dates,
  room,
  onOccupancy,
  onQuote,
  taken = {},
  shownTypeId,
}: GroupRateProps) => {
  const { t } = useTranslation('pms');
  const money = useMoneyText();
  const { adults, children } = room;
  const [selected, setSelected] = useState(room.roomTypeId ?? '');
  const [rate, setRate] = useState(room.ratePlanId ?? '');

  const availability = useAvailableRoom(propertyId, dates, adults, children);

  const own = selected || shownTypeId;
  const { items, names } = useTypesLeft(availability.data, taken, own);

  const first = firstOffer(availability.data);
  const roomTypeIds = items.map((available) => available.roomType.id);

  const item =
    items.find((available) => available.roomType.id === own) ??
    items.find((available) => available.roomType.id === first?.roomTypeId) ??
    items[0];

  const roomTypeId = item?.roomType.id;
  const offers = item?.offers.filter((offer) => bookable(item, offer)) ?? [];
  const chosenRate = offers.find(({ ratePlanId }) => ratePlanId === rate) ?? offers[0];
  const currency = availability.data?.currency;

  useReportedQuote(
    prefix,
    onQuote,
    item && { id: item.roomType.id, name: item.roomType.name, available: item.available },
    chosenRate,
    currency,
  );

  const rateNames = Object.fromEntries(
    offers.map((offer) => [
      offer.ratePlanId,
      `${offer.ratePlanName} · ${money(offer.price?.total ?? 0, availability.data?.currency ?? '')}`,
    ]),
  );

  return (
    <>
      <Occupancy prefix={prefix} room={room} onOccupancy={onOccupancy} />
      <RowSelect
        key={`${first?.roomTypeId ?? ''}:${roomTypeIds.join(',')}`}
        label={t('Room type')}
        icon={FIELD_ICONS.roomType}
        name={`${prefix}roomTypeId`}
        options={roomTypeIds}
        names={names}
        loading={availability.isFetching && !availability.data}
        required
        defaultValue={roomTypeId}
        onChange={setSelected}
        hint={
          availability.data && !items.length
            ? t('no-room-type-left', 'No room type has rooms left for these dates and guests.')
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
        defaultValue={chosenRate?.ratePlanId}
        onChange={setRate}
      />
      <ErrorText error={availability.error} />
    </>
  );
};
