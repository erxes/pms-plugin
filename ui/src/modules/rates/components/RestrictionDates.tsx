import { DayText } from '~/components/Cells.tsx';
import type { Restriction } from '@/rates/types/restriction.ts';

/** The days a restriction covers: one day, or its first and last. */
export const RestrictionDates = ({
  restriction: { dateFrom, dateTo },
}: {
  restriction: Pick<Restriction, 'dateFrom' | 'dateTo'>;
}) =>
  dateFrom === dateTo ? (
    <DayText value={dateFrom} />
  ) : (
    <>
      <DayText value={dateFrom} /> – <DayText value={dateTo} />
    </>
  );
