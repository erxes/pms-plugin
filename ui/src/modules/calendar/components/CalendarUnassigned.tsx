import { Button, useFormat } from 'erxes-ui';
import { useTranslation } from 'react-i18next';
import { ErrorText } from '~/components/Page.tsx';
import { useLabel } from '~/lib/format.ts';
import type { GridReservation, GridRoom, ListedGrid } from '@/calendar/types/grid.ts';
import { CalendarBookingList } from './CalendarBookingList.tsx';

type Choice = Pick<GridRoom, 'id' | 'number' | 'state'>;

const RoomChoices = ({
  selected,
  choices,
  loading,
  pending,
  error,
  assign,
}: {
  selected: GridReservation;
  choices: Choice[];
  loading: boolean;
  pending: boolean;
  error: unknown;
  assign: (roomId: string) => void;
}) => {
  const { t } = useTranslation('pms');
  const statusName = useLabel();

  return (
    <div className="sticky top-0 z-10 space-y-2 border-b bg-background p-3">
      <p className="wrap-anywhere text-sm font-medium">
        {t('Assign room')} · {selected.guestName ?? selected.number}
      </p>
      <ErrorText error={error} />
      {loading && <p className="text-sm text-muted-foreground">{t('Loading…')}</p>}
      {!loading && !error && choices.length === 0 && (
        <p className="text-sm text-muted-foreground">
          {t('calendar-no-matching-rooms', 'No rooms are free for the whole stay.')}
        </p>
      )}
      <div className="flex flex-wrap gap-1">
        {choices.map((room) => (
          <Button
            key={room.id}
            size="sm"
            variant="outline"
            disabled={pending}
            onClick={() => assign(room.id)}
          >
            {room.number} · {statusName(room.state)}
          </Button>
        ))}
      </div>
    </div>
  );
};

export const CalendarUnassigned = ({
  reservations,
  grid,
  shown,
  onToggle,
  editable,
  selected,
  onSelect,
  choices,
  loading,
  pending,
  error,
  assign,
}: {
  reservations: GridReservation[];
  grid: ListedGrid;
  shown: boolean;
  onToggle: () => void;
  editable: boolean;
  selected?: GridReservation | undefined;
  onSelect: (id: string | null) => void;
  choices: Choice[];
  loading: boolean;
  pending: boolean;
  error: unknown;
  assign: (roomId: string) => void;
}) => {
  const { t } = useTranslation('pms');
  const format = useFormat();

  if (!shown && reservations.length === 0) return null;

  return (
    <div className="flex min-h-0 shrink-0 flex-col gap-2">
      <Button
        variant="outline"
        size="sm"
        className="self-start"
        aria-expanded={shown}
        onClick={onToggle}
      >
        {t('calendar-unassigned-bookings', 'Unassigned reservations')} (
        {format.number(reservations.length)})
      </Button>
      {shown && (
        <section aria-label={t('Unassigned')} className="max-h-60 overflow-auto rounded-lg border">
          {selected && (
            <RoomChoices
              selected={selected}
              choices={choices}
              loading={loading}
              pending={pending}
              error={error}
              assign={assign}
            />
          )}
          <CalendarBookingList
            reservations={reservations}
            grid={grid}
            empty={t('calendar-no-unassigned', 'No unassigned reservations.')}
            renderAction={
              editable
                ? (booking) => (
                    <Button
                      size="sm"
                      variant={selected?.id === booking.id ? 'secondary' : 'outline'}
                      aria-pressed={selected?.id === booking.id}
                      disabled={pending}
                      onClick={() => onSelect(selected?.id === booking.id ? null : booking.id)}
                    >
                      {t('Assign room')}
                    </Button>
                  )
                : undefined
            }
          />
        </section>
      )}
    </div>
  );
};
