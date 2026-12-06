import { TZDate } from '@date-fns/tz';
import { IconPencil, IconReceipt2 } from '@tabler/icons-react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Button, useFormat, useOpenRecord } from 'erxes-ui';
import type { TRecordDraftProps, TRecordSlotProps } from 'erxes-ui';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { z } from 'zod';
import { DetailRow, DetailSection, Loaded, PanelTitle } from '~/components/Panel.tsx';
import { RecordNotes } from '~/components/RecordNotes.tsx';
import { FIELD_ICONS } from '~/lib/fieldIcons.ts';
import { RECORDS } from '~/lib/records.ts';
import { orpc } from '~/orpc.ts';
import { useBooking, useUpdateBooking } from '@/restaurant/hooks/useBookings.ts';
import { useOutlet } from '@/restaurant/hooks/useRestaurant.ts';
import type { Outlet, TableBooking } from '@/restaurant/types.ts';
import { BookingForm, placeFrom, placeOf } from './BookingForm.tsx';
import { StatusButtons } from './BookingStatus.tsx';

/** Where a booking is: its tables, or its whole hall. */
export const whereOf = (booking: Pick<TableBooking, 'wholeHall' | 'hallName' | 'tableNames'>) =>
  booking.wholeHall ? booking.hallName : `${booking.tableNames.join(', ')} · ${booking.hallName}`;

export const BookingTitle = ({ contentId }: TRecordSlotProps) => {
  const booking = useBooking(contentId);

  return (
    <PanelTitle loading={booking.isPending} error={booking.error} status={booking.data?.status}>
      {booking.data && `${booking.data.guestName} · ${whereOf(booking.data)}`}
    </PanelTitle>
  );
};

const Details = ({ booking, outlet }: { booking: TableBooking; outlet: Outlet }) => {
  const { t } = useTranslation('pms');
  const format = useFormat();
  const local = (at: Date) => new TZDate(at.getTime(), outlet.timezone);
  const { open } = useOpenRecord();

  return (
    <DetailSection title={t('Table booking')}>
      <DetailRow label={t('When')} icon={FIELD_ICONS.date}>
        {format.dateTime(local(booking.startsAt))} – {format.time(local(booking.endsAt))}
      </DetailRow>
      <DetailRow label={t('Where')} icon={FIELD_ICONS.room}>
        {`${whereOf(booking)} · ${booking.outletName}`}
      </DetailRow>
      <DetailRow label={t('Guests')} icon={FIELD_ICONS.guests}>
        {booking.partySize}
      </DetailRow>
      <DetailRow label={t('Guest')} icon={FIELD_ICONS.customer}>
        {booking.guestName}
      </DetailRow>
      <DetailRow label={t('Phone')} icon={FIELD_ICONS.phone}>
        <a href={`tel:${booking.guestPhone}`} className="underline">
          {booking.guestPhone}
        </a>
      </DetailRow>
      {booking.guestEmail && (
        <DetailRow label={t('Email')} icon={FIELD_ICONS.email}>
          {booking.guestEmail}
        </DetailRow>
      )}
      {booking.note && (
        <DetailRow label={t('Note')} icon={FIELD_ICONS.note}>
          {booking.note}
        </DetailRow>
      )}
      <DetailRow label={t('Booked by')} icon={FIELD_ICONS.member}>
        {booking.source === 'website' ? t('Guest online') : t('Staff')}
      </DetailRow>
      {booking.checkId && (
        <Button
          variant="outline"
          className="self-start"
          onClick={() =>
            open({ contentType: RECORDS.check.type, contentId: booking.checkId ?? '' })
          }
        >
          <IconReceipt2 />
          {t('Open the check')}
        </Button>
      )}
    </DetailSection>
  );
};

const Shown = ({ booking, outlet }: { booking: TableBooking; outlet: Outlet }) => {
  const { t } = useTranslation('pms');
  const { open } = useOpenRecord();
  const update = useUpdateBooking();
  const [editing, setEditing] = useState(false);
  const changeable = ['requested', 'booked', 'seated'].includes(booking.status);

  if (editing) {
    return (
      <BookingForm
        outlet={outlet}
        initial={placeFrom(booking, outlet.timezone)}
        guest={booking}
        except={booking.id}
        pending={update.isPending}
        error={update.error}
        submit={t('Save')}
        onCancel={() => setEditing(false)}
        onSave={(input) =>
          update.mutate({ id: booking.id, ...input }, { onSuccess: () => setEditing(false) })
        }
      />
    );
  }

  return (
    <div className="flex flex-col gap-2">
      <div className="flex flex-wrap items-center gap-2 px-3 pt-3">
        <StatusButtons
          booking={booking}
          onSeated={(checkId) => open({ contentType: RECORDS.check.type, contentId: checkId })}
        />
        {changeable && (
          <Button variant="ghost" onClick={() => setEditing(true)}>
            <IconPencil />
            {t('Change')}
          </Button>
        )}
      </div>
      <Details booking={booking} outlet={outlet} />
    </div>
  );
};

const WithOutlet = ({ booking }: { booking: TableBooking }) => (
  <Loaded query={useOutlet(booking.outletId)}>
    {(outlet) => <Shown booking={booking} outlet={outlet} />}
  </Loaded>
);

/** The Detail tab: when, where and who, the next steps, and changing the booking. */
export const BookingDetail = ({ contentId }: TRecordSlotProps) => (
  <Loaded query={useBooking(contentId)}>
    {(booking) => (
      <>
        <RecordNotes
          subject={{ type: 'table_booking', id: booking.id }}
          propertyId={booking.propertyId}
        />
        <WithOutlet booking={booking} />
      </>
    )}
  </Loaded>
);

/** What the timeline or a table hands the draft: the outlet, and where and when it starts. */
const Defaults = z.object({
  outletId: z.string(),
  hallId: z.string().optional(),
  tableIds: z.array(z.string()).optional(),
  wholeHall: z.boolean().optional(),
  startsAt: z.coerce.date().optional(),
});

const NewAt = ({
  outlet,
  at,
  onCreated,
  onCancel,
}: {
  outlet: Outlet;
  at: z.infer<typeof Defaults>;
} & Pick<TRecordDraftProps, 'onCreated' | 'onCancel'>) => {
  const { t } = useTranslation('pms');
  const queryClient = useQueryClient();

  const create = useMutation(
    orpc.tableBooking.create.mutationOptions({
      onSuccess: (booking) => {
        void queryClient.invalidateQueries({ queryKey: orpc.tableBooking.key() });
        onCreated(booking.id);
      },
    }),
  );

  return (
    <BookingForm
      outlet={outlet}
      initial={placeOf(outlet, at)}
      pending={create.isPending}
      error={create.error}
      submit={t('Book')}
      onCancel={onCancel}
      onSave={(input) => create.mutate(input)}
    />
  );
};

/** The New booking draft, opened from the timeline or the floor; Save books it at once. */
export const BookingNew = ({ defaults, onCreated, onCancel }: TRecordDraftProps) => {
  const at = Defaults.safeParse(defaults).data ?? { outletId: '' };

  return (
    <Loaded query={useOutlet(at.outletId)}>
      {(outlet) => <NewAt outlet={outlet} at={at} onCreated={onCreated} onCancel={onCancel} />}
    </Loaded>
  );
};
