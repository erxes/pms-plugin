import { useQueries } from '@tanstack/react-query';
import { Button, PanelSection } from 'erxes-ui';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { DayRange } from '~/components/DateRows.tsx';
import { ErrorText } from '~/components/Page.tsx';
import { RowInput } from '~/components/Panel.tsx';
import { FIELD_ICONS } from '~/lib/fieldIcons.ts';
import { orpc } from '~/orpc.ts';
import { refetchAtHoldChange } from '~/lib/holdChange.ts';
import type { Availability } from '@/reservations/types/booking.ts';
import { bookable } from '@/reservations/utils/offerSelection.ts';
import {
  type GroupOffer,
  type RoomPlan,
  MAX_ROOM_ADULTS,
  groupRoomCounts,
  planGroupRooms,
} from '@/reservations/utils/groupRoomPlan.ts';

const optionsOf = (availability: Availability | undefined): GroupOffer[] =>
  (availability?.items ?? []).flatMap((item) => {
    const offer = item.offers
      .filter((rate) => bookable(item, rate) && rate.price)
      .toSorted((a, b) => (a.price?.total ?? 0) - (b.price?.total ?? 0))[0];

    return offer?.price
      ? [
          {
            roomTypeId: item.roomType.id,
            ratePlanId: offer.ratePlanId,
            available: item.available,
            total: offer.price.total,
          },
        ]
      : [];
  });

const useGroupPlan = (propertyId: string, dates: DayRange, counts: number[]) => {
  const sizes = [...new Set(counts)];

  const offers = useQueries({
    queries: sizes.map((adults) => ({
      ...orpc.availability.search.queryOptions({
        input: { propertyId, checkIn: dates.from, checkOut: dates.to, adults, children: 0 },
      }),
      enabled: dates.to > dates.from,
      refetchInterval: refetchAtHoldChange,
    })),
  });

  const ready = offers.length > 0 && offers.every((query) => query.isSuccess && !query.isFetching);

  const plan = ready
    ? planGroupRooms(
        counts,
        new Map(sizes.map((size, index) => [size, optionsOf(offers[index]?.data)])),
      )
    : null;

  return { ready, plan, error: offers.find((query) => query.error)?.error };
};

export const GroupRoomSetup = ({
  propertyId,
  dates,
  onPlan,
}: {
  propertyId: string;
  dates: DayRange;
  onPlan: (plan: RoomPlan[]) => void;
}) => {
  const { t } = useTranslation('pms');
  const [guests, setGuests] = useState<number>();
  const [perRoom, setPerRoom] = useState('2');
  const counts = groupRoomCounts(guests ?? 0, Number(perRoom));
  const { ready, plan, error } = useGroupPlan(propertyId, dates, counts);

  return (
    <PanelSection nested title={t('group-room-setup', 'Plan rooms by guest count')}>
      <RowInput
        label={t('group-total-adults', 'Total adults')}
        icon={FIELD_ICONS.guests}
        name="groupTotalAdults"
        type="number"
        min={2}
        value={guests ?? ''}
        onChange={(event) => {
          const value = event.currentTarget.valueAsNumber;

          setGuests(Number.isNaN(value) ? undefined : value);
        }}
      />
      <RowInput
        label={t('group-adults-per-room', 'Adults per room')}
        icon={FIELD_ICONS.room}
        name="groupAdultsPerRoom"
        type="number"
        min={1}
        max={MAX_ROOM_ADULTS}
        value={perRoom}
        onChange={(event) => setPerRoom(event.currentTarget.value)}
      />
      {guests !== undefined && perRoom !== '' && counts.length === 0 && (
        <p className="text-sm text-muted-foreground">
          {t(
            'group-rooms-count-limit',
            'Choose a guest count and occupancy that use 2 to 50 rooms.',
          )}
        </p>
      )}
      {ready && !plan && (
        <p className="text-sm text-warning-text">
          {t(
            'group-bulk-not-enough',
            'There are not enough rooms for these dates and guests per room.',
          )}
        </p>
      )}
      <ErrorText error={error} />
      <div className="flex flex-wrap gap-2">
        <Button type="button" disabled={!plan} onClick={() => plan && onPlan(plan)}>
          {counts.length
            ? t('group-generate-rooms', 'Generate {{count}} rooms', { count: counts.length })
            : t('group-generate', 'Generate rooms')}
        </Button>
        <Button
          type="button"
          variant="outline"
          onClick={() => onPlan([{ adults: 2, quantity: 2 }])}
        >
          {t('group-set-rooms-manually', 'Set rooms manually')}
        </Button>
      </div>
    </PanelSection>
  );
};
