import { IconBed } from '@tabler/icons-react';
import { useQuery } from '@tanstack/react-query';
import { ScrollArea, Skeleton } from 'erxes-ui';
import { useTranslation } from 'react-i18next';
import { Blank } from '~/components/Blank.tsx';
import { ErrorText } from '~/components/Page.tsx';
import { Section } from '~/components/Section.tsx';
import { useHotelToday } from '~/lib/property.tsx';
import { orpc } from '~/orpc.ts';
import { CalendarHeader } from '@/calendar/components/CalendarHeader.tsx';
import { DayCell } from '@/calendar/components/CalendarDayCell.tsx';
import type { DayColumn } from '@/calendar/types/grid.ts';
import { columnsOf } from '@/calendar/utils/lanes.ts';
import { roomsToSellRows, type SellRow, sellTone } from '@/reports/utils/roomsToSell.ts';

const TONES: Record<ReturnType<typeof sellTone>, string> = {
  none: 'font-semibold text-destructive-text',
  few: 'font-semibold text-warning-text',
  plenty: 'text-muted-foreground',
};

/** The rooms of a number left, coloured red at none or oversold and amber at a few. */
const SellCount = ({ available }: { available: number }) => (
  <span className={`tabular-nums ${TONES[sellTone(available)]}`}>{available}</span>
);

const TypeRow = ({ row, columns }: { row: SellRow; columns: DayColumn[] }) => {
  const { t } = useTranslation('pms');
  const cssVariables: Record<`--${string}`, string> = { '--lanes': '1' };

  return (
    <div className="pms-calendar pms-lanes border-t" style={cssVariables}>
      <div className="pms-label sticky left-0 z-20 flex min-w-0 flex-col justify-center border-r bg-sidebar px-3 py-1.5">
        <span className="text-sm font-semibold wrap-anywhere">{row.name}</span>
        {row.lowest !== null && (
          <span className="text-xs text-muted-foreground">
            {t('rooms-to-sell-lowest', 'Fewest')} <SellCount available={row.lowest} />
          </span>
        )}
      </div>
      {row.nights.map((night, index) => {
        const column = columns[index];

        return (
          column && (
            <DayCell key={night.night} column={column}>
              <span
                className="flex h-full items-center justify-center text-xs"
                title={t('rooms-to-sell-cell', {
                  defaultValue:
                    '{{total}} rooms, {{blocked}} blocked, {{sold}} sold, {{held}} held',
                  total: night.total,
                  blocked: night.blocked,
                  sold: night.sold,
                  held: night.held,
                })}
              >
                <SellCount available={night.available} />
              </span>
            </DayCell>
          )
        );
      })}
    </div>
  );
};

/**
 * Each room type's rooms left to sell on each night from `from` to `to`, the calendar's
 * figures: rooms that can be sold less blocked, sold and held. An oversold night goes below 0.
 */
export const RoomsToSell = ({
  propertyId,
  from,
  to,
}: {
  propertyId: string;
  from: string;
  to: string;
}) => {
  const { t } = useTranslation('pms');
  const today = useHotelToday(propertyId);
  const saleable = useQuery(orpc.report.saleable.queryOptions({ input: { propertyId, from, to } }));

  const title = t('Rooms to sell');

  const description = t(
    'rooms-to-sell-hint',
    'Rooms you can still sell each night: red is none left or oversold, amber is two or fewer.',
  );

  if (!saleable.data) {
    return (
      <Section title={title} description={description}>
        <ErrorText error={saleable.error} />
        {saleable.isLoading && <Skeleton className="m-4 h-24" />}
      </Section>
    );
  }

  const { days, rows } = roomsToSellRows(saleable.data);
  const columns = columnsOf(days, today);
  const cssVariables: Record<`--${string}`, string> = { '--days': String(columns.length) };

  return (
    <Section title={title} description={description}>
      {rows.length === 0 ? (
        <Blank
          icon={IconBed}
          title={t('forecast-no-rooms', 'No sellable rooms yet')}
          hint={t('forecast-no-rooms-hint', 'Add rooms to a room type to forecast them.')}
        />
      ) : (
        <div className="min-w-0" style={cssVariables}>
          <ScrollArea.Root gutter className="min-w-0">
            <ScrollArea.Viewport render={<section />} aria-label={title} tabIndex={0}>
              <CalendarHeader columns={columns} />
              {rows.map((row) => (
                <TypeRow key={row.roomTypeId} row={row} columns={columns} />
              ))}
            </ScrollArea.Viewport>
            <ScrollArea.Bar orientation="horizontal" className="opacity-100" />
          </ScrollArea.Root>
        </div>
      )}
    </Section>
  );
};
