import { addDays } from '@pms/api/dates';
import { useQuery } from '@tanstack/react-query';
import { Skeleton } from 'erxes-ui';
import { useTranslation } from 'react-i18next';
import { ErrorText } from '~/components/Page.tsx';
import { Section, SectionLink } from '~/components/Section.tsx';
import { orpc } from '~/orpc.ts';
import { roomsToSellRows, type SellRow, sellTone } from '@/reports/utils/roomsToSell.ts';

/** How many nights the strip shows, tonight included. */
const NIGHTS = 14;

const TONES: Record<ReturnType<typeof sellTone>, string> = {
  none: 'font-semibold text-destructive-text',
  few: 'font-semibold text-warning-text',
  plenty: 'text-muted-foreground',
};

const CELL_TONES: Record<ReturnType<typeof sellTone>, string> = {
  none: 'bg-destructive/10 font-semibold text-destructive-text',
  few: 'bg-warning/10 font-semibold text-warning-text',
  plenty: 'bg-muted text-muted-foreground',
};

/** One room type: tonight's rooms left, the fewest over the strip and each night. */
const TypeRow = ({ row }: { row: SellRow }) => {
  const { t } = useTranslation('pms');
  const tonight = row.nights[0]?.available ?? 0;

  return (
    <li className="flex min-w-0 flex-col gap-2">
      <div className="flex items-baseline justify-between gap-2">
        <span className="min-w-0 text-sm wrap-anywhere">{row.name}</span>
        <span className="flex shrink-0 items-baseline gap-3 text-sm">
          {row.lowest !== null && (
            <span className="text-xs text-muted-foreground">
              {t('rooms-to-sell-lowest', 'Fewest')}{' '}
              <span className={`tabular-nums ${TONES[sellTone(row.lowest)]}`}>{row.lowest}</span>
            </span>
          )}
          <span className={`text-xl tabular-nums ${TONES[sellTone(tonight)]}`} title={t('Tonight')}>
            {tonight}
          </span>
        </span>
      </div>
      <ol className="grid grid-cols-14 gap-0.5">
        {row.nights.map((night) => (
          <li
            key={night.night}
            className={`rounded-sm py-0.5 text-center text-xs tabular-nums ${CELL_TONES[sellTone(night.available)]}`}
            title={`${night.night}: ${t('rooms-to-sell-cell', {
              defaultValue: '{{total}} rooms, {{blocked}} blocked, {{sold}} sold, {{held}} held',
              total: night.total,
              blocked: night.blocked,
              sold: night.sold,
              held: night.held,
            })}`}
          >
            {night.available}
          </li>
        ))}
      </ol>
    </li>
  );
};

/**
 * Each room type's rooms left to sell tonight, its next two weeks night by night and the
 * fewest it has on any of them, so the front desk sees what it can still sell without the
 * calendar. Red is none left or oversold, amber is two or fewer. `to`, when given, links to the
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

  const saleable = useQuery(
    orpc.report.saleable.queryOptions({
      input: { propertyId, from: today, to: addDays(today, NIGHTS - 1) },
    }),
  );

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
      actions={to && <SectionLink to={to}>{t('Details')}</SectionLink>}
    >
      <ul className="grid gap-4 px-4 py-3 @3xl:grid-cols-2 @6xl:grid-cols-3">
        {rows.map((row) => (
          <TypeRow key={row.roomTypeId} row={row} />
        ))}
      </ul>
    </Section>
  );
};
