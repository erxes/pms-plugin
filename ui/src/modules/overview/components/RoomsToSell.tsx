import { addDays } from '@pms/api/dates';
import { useQuery } from '@tanstack/react-query';
import { Skeleton, useFormat } from 'erxes-ui';
import { useTranslation } from 'react-i18next';
import { ErrorText } from '~/components/Page.tsx';
import { Section, SectionLink } from '~/components/Section.tsx';
import { refetchAtHoldChange } from '~/lib/holdChange.ts';
import { orpc } from '~/orpc.ts';
import {
  roomsToSellRows,
  SELL_TONES,
  type SellNight,
  type SellRow,
  sellTone,
} from '@/reports/utils/roomsToSell.ts';

/** How many nights the strip shows, tonight included. */
const NIGHTS = 14;

const CELL_TONES: Record<ReturnType<typeof sellTone>, string> = {
  none: 'bg-destructive/10 font-semibold text-destructive-text',
  few: 'bg-warning/10 font-semibold text-warning-text',
  plenty: 'bg-muted text-muted-foreground',
};

/**
 * One night of the strip: its weekday and day (with «Tonight» on the first) over the rooms left.
 * A screen reader hears it as one phrase, the date and the count, instead of three loose numbers.
 */
const NightCell = ({ night, tonight }: { night: SellNight; tonight: boolean }) => {
  const { t } = useTranslation('pms');
  const format = useFormat();
  const date = `${night.night}T00:00:00`;
  const day = format.date(date, 'EEE d');

  const left = t('rooms-to-sell-night', {
    defaultValue: '{{day}}: {{count}} rooms left',
    day: tonight ? `${t('Tonight')}, ${day}` : day,
    count: night.available,
  });

  return (
    <li
      title={`${left}. ${t('rooms-to-sell-cell', {
        defaultValue: '{{total}} rooms, {{blocked}} blocked, {{sold}} sold, {{held}} held',
        total: night.total,
        blocked: night.blocked,
        sold: night.sold,
        held: night.held,
      })}`}
      className={`flex min-w-0 flex-col items-center rounded-sm px-0.5 py-1 text-center text-xs leading-tight ${CELL_TONES[sellTone(night)]}`}
    >
      <span className="sr-only">{left}</span>
      {tonight && (
        <span aria-hidden className="font-medium">
          {t('tonight-short', 'Tonight')}
        </span>
      )}
      <span aria-hidden className="font-normal">
        {format.date(date, 'EEE')}
      </span>
      <span aria-hidden className="font-normal">
        {format.date(date, 'd')}
      </span>
      <span aria-hidden className="mt-auto pt-0.5 text-sm tabular-nums">
        {night.available}
      </span>
    </li>
  );
};

/** One room type: tonight's rooms left, the fewest over the strip and each night. */
const TypeRow = ({ row }: { row: SellRow }) => {
  const { t } = useTranslation('pms');
  const tonight = row.nights[0];

  return (
    <li className="flex min-w-0 flex-col gap-2">
      <div className="flex items-baseline justify-between gap-2">
        <span className="min-w-0 text-sm wrap-anywhere">{row.name}</span>
        <span className="flex shrink-0 items-baseline gap-3 text-sm">
          {row.lowest && (
            <span className="text-xs text-muted-foreground">
              {t('rooms-to-sell-lowest', 'Fewest')}{' '}
              <span className={`tabular-nums ${SELL_TONES[sellTone(row.lowest)]}`}>
                {row.lowest.available}
              </span>
            </span>
          )}
          {tonight && (
            <span
              className={`text-xl tabular-nums ${SELL_TONES[sellTone(tonight)]}`}
              title={t('Tonight')}
            >
              {tonight.available}
            </span>
          )}
        </span>
      </div>
      <ol className="grid grid-cols-7 gap-0.5 @xl:grid-cols-14">
        {row.nights.map((night, index) => (
          <NightCell key={night.night} night={night} tonight={index === 0} />
        ))}
      </ol>
    </li>
  );
};

/**
 * Each room type's rooms left to sell tonight, its next two weeks night by night and the
 * fewest it has on any of them, so the front desk sees what it can still sell without the
 * calendar. Red is none left or oversold, amber is two or fewer of a type partly taken. `to`, when given, links to the
 * forecast, which only a member who can see reports may open.
 */
export const RoomsToSell = ({
  propertyId,
  today,
  to,
}: {
  propertyId: string;
  today: string;
  to?: string;
}) => {
  const { t } = useTranslation('pms');

  const saleable = useQuery({
    ...orpc.report.saleable.queryOptions({
      input: { propertyId, from: today, to: addDays(today, NIGHTS - 1) },
    }),
    refetchInterval: refetchAtHoldChange,
  });

  if (!saleable.data) {
    return (
      <>
        <ErrorText error={saleable.error} />
        {saleable.isLoading && <Skeleton className="h-24 shrink-0" />}
      </>
    );
  }

  const { rows } = roomsToSellRows(saleable.data);

  if (!rows.length) return null;

  return (
    <Section
      title={t('Rooms to sell')}
      description={t('rooms-to-sell-overview-hint', {
        defaultValue: 'Tonight and the next {{count}} nights.',
        count: NIGHTS - 1,
      })}
      actions={
        to && (
          <SectionLink
            to={to}
            label={t('overview-open-report', 'Open the {{report}} report', {
              report: t('Rooms to sell'),
            })}
          >
            {t('Details')}
          </SectionLink>
        )
      }
    >
      <ul className="grid gap-4 px-4 py-3 @5xl:grid-cols-2">
        {rows.map((row) => (
          <TypeRow key={row.roomTypeId} row={row} />
        ))}
      </ul>
    </Section>
  );
};
