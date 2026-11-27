import { useQuery } from '@tanstack/react-query';
import { cn, Toggle } from 'erxes-ui';
import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { orpc } from '~/orpc.ts';
import type { FreeTables } from '@/restaurant/types.ts';

type FreeTable = FreeTables['tables'][number];

/** One table to pick: its seats, or that a booking holds it then. */
const TableToggle = ({
  table,
  picked,
  onPick,
}: {
  table: FreeTable;
  picked: boolean;
  onPick: (on: boolean) => void;
}) => {
  const { t } = useTranslation('pms');

  return (
    <Toggle
      variant="outline"
      size="sm"
      pressed={picked}
      disabled={!table.free && !picked}
      aria-label={
        table.free
          ? t('table-free-seats', '{{name}}, {{seats}} seats', table)
          : t('table-booked-then', '{{name}}, booked then', table)
      }
      onPressedChange={onPick}
    >
      {table.name}
      <span className={cn(table.free ? 'text-muted-foreground' : 'text-destructive-text')}>
        · {table.free ? table.seats : t('taken', 'taken')}
      </span>
    </Toggle>
  );
};

/** Where and when the picker looks: the hall's tables, free or not then. */
export interface PickAt {
  outletId: string;
  hallId: string;
  wholeHall: boolean;
  tableIds: string[];
  startsAt: Date;
  minutes: number;
  partySize: number;
}

/** A hall to book tables in that has none drawn yet. */
const NoTablesYet = ({ hall, closed }: { hall: string; closed: ReactNode }) => {
  const { t } = useTranslation('pms');

  return (
    <>
      {closed}
      <p role="alert" className="text-xs text-warning-text">
        {t('hall-no-tables-yet', '{{hall}} has no tables yet: draw them on its floor plan.', {
          hall,
        })}
      </p>
    </>
  );
};

/**
 * The hall's tables to pick from, each with its seats or that a booking holds it then. A held
 * table can't be picked; one the booking already has stays picked. Booking the whole hall says
 * whether it is free.
 */
export const TablePicker = ({
  at,
  except,
  onChange,
}: {
  at: PickAt;
  except?: string | undefined;
  onChange: (tableIds: string[]) => void;
}) => {
  const { t } = useTranslation('pms');

  const free = useQuery({
    ...orpc.tableBooking.free.queryOptions({
      input: {
        outletId: at.outletId,
        startsAt: at.startsAt,
        minutes: at.minutes,
        partySize: at.partySize,
        except,
      },
      enabled: !Number.isNaN(at.startsAt.getTime()),
    }),
    placeholderData: (previous) => previous,
  });

  const tables = free.data?.tables.filter((table) => table.hallId === at.hallId) ?? [];
  const hall = free.data?.halls.find((each) => each.id === at.hallId);

  const seats = tables
    .filter((table) => at.tableIds.includes(table.id))
    .reduce((sum, table) => sum + table.seats, 0);

  const closed = free.data && !free.data.withinHours && (
    <p role="alert" className="text-xs text-warning-text">
      {t('booking-outside-hours', 'The outlet is closed then.')}
    </p>
  );

  if (at.wholeHall) {
    return (
      <>
        {closed}
        {hall && !hall.free && (
          <p role="alert" className="text-xs text-destructive-text">
            {t('hall-busy', '{{hall}} has bookings then.', { hall: hall.name })}
          </p>
        )}
      </>
    );
  }

  if (hall && !tables.length) return <NoTablesYet hall={hall.name} closed={closed} />;

  return (
    <div className="flex flex-col gap-2">
      {closed}
      <div className="flex flex-wrap gap-1.5">
        {tables.map((table) => (
          <TableToggle
            key={table.id}
            table={table}
            picked={at.tableIds.includes(table.id)}
            onPick={(on) =>
              onChange(
                on ? [...at.tableIds, table.id] : at.tableIds.filter((id) => id !== table.id),
              )
            }
          />
        ))}
      </div>
      <p
        className={cn(
          'text-xs',
          seats < at.partySize ? 'text-warning-text' : 'text-muted-foreground',
        )}
      >
        {t('tables-picked', '{{count}} tables, {{seats}} seats for {{party}} guests', {
          count: at.tableIds.length,
          seats,
          party: at.partySize,
        })}
      </p>
    </div>
  );
};
