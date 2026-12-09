import { useNow } from '~/lib/useNow.ts';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useOpenRecord, toast } from 'erxes-ui';
import { useAccess } from '~/lib/access.tsx';
import { useErrorText } from '~/lib/errors.ts';
import { RECORDS } from '~/lib/records.ts';
import { orpc } from '~/orpc.ts';
import { useTranslation } from 'react-i18next';
import type { Outlet } from '@/restaurant/types.ts';

/** Other staff book and seat tables too, so the bookings are read again now and then. */
export const REFRESH_MS = 30_000;

export const useBooking = (id: string) =>
  useQuery(orpc.tableBooking.get.queryOptions({ input: { id }, enabled: Boolean(id) }));

/** An outlet's bookings that overlap `from` to `to`. */
export const useBookingRange = (
  { id, propertyId }: Pick<Outlet, 'id' | 'propertyId'>,
  from: Date,
  to: Date,
) =>
  useQuery({
    ...orpc.tableBooking.list.queryOptions({
      input: { propertyId, outletId: id, from, to },
      enabled: Boolean(id),
    }),
    refetchInterval: REFRESH_MS,
  });

const HOUR_MS = 3_600_000;

/** The outlet's bookings still to come within the hour, or due now and not seated yet. */
export const useUpcomingBookings = ({ id, propertyId }: Pick<Outlet, 'id' | 'propertyId'>) => {
  const now = useNow();
  const { can } = useAccess();

  return useQuery({
    ...orpc.tableBooking.list.queryOptions({
      input: {
        propertyId,
        outletId: id,
        from: now,
        to: new Date(now.getTime() + HOUR_MS),
        statuses: ['requested', 'booked'],
      },
      // A waiter whose role sees no bookings gets the floor without them.
      enabled: can('pms.table_booking.view'),
    }),
    refetchInterval: REFRESH_MS,
  });
};

/** After a change the bookings, the floor's checks and its tables read again. */
const useRefresh = () => {
  const queryClient = useQueryClient();

  return () => {
    void queryClient.invalidateQueries({ queryKey: orpc.tableBooking.key() });
    void queryClient.invalidateQueries({ queryKey: orpc.check.key() });
  };
};

const useFailed = (title: string) => {
  const errorText = useErrorText();

  return (error: unknown) =>
    toast({ variant: 'destructive', title, description: errorText(error) });
};

/** Confirms, seats, completes, cancels or marks a booking a no-show. */
export const useSetBookingStatus = () => {
  const { t } = useTranslation('pms');

  return useMutation(
    orpc.tableBooking.setStatus.mutationOptions({
      onSettled: useRefresh(),
      onError: useFailed(t('booking-not-changed', 'Could not change the booking')),
    }),
  );
};

/** Moves a booking to another time or table, or changes its guest. */
export const useUpdateBooking = () => {
  const { t } = useTranslation('pms');

  return useMutation(
    orpc.tableBooking.update.mutationOptions({
      onSettled: useRefresh(),
      onError: useFailed(t('booking-not-moved', 'Could not move the booking')),
    }),
  );
};

/** Where a new booking starts, as the timeline or a table passes it to the draft. */
export interface NewBookingAt {
  outletId: string;
  hallId?: string;
  tableIds?: string[];
  wholeHall?: boolean;
  startsAt?: Date;
}

/** Opens the New booking draft in core's side panel, filled in with where and when. */
export const useNewBooking = () => {
  const { openNew } = useOpenRecord();

  return (at: NewBookingAt) =>
    openNew(RECORDS.tableBooking.type, {
      ...at,
      ...(at.startsAt ? { startsAt: at.startsAt.toISOString() } : {}),
    });
};
