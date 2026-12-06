import { daysBetween } from '@pms/api/dates';
import { useFormat } from 'erxes-ui';
import { useTranslation } from 'react-i18next';
import type { GroupLines } from '@/reservations/hooks/useGroupLines.ts';
import { Money } from '~/components/Cells.tsx';
import type { DayRange } from '~/components/DateRows.tsx';

/** The group's size, nights and price, shown above the save button. */
export const GroupTotal = ({
  group,
  dates,
}: {
  group: Pick<GroupLines, 'lines' | 'quotes' | 'totals'>;
  dates: DayRange;
}) => {
  const { t } = useTranslation('pms');
  const format = useFormat();
  const priced = group.lines.map((line) => ({ line, quote: group.quotes[line.id] }));
  const currency = priced[0]?.quote?.currency;

  const total =
    currency && priced.every(({ quote }) => quote?.currency === currency)
      ? priced.reduce((sum, { line, quote }) => sum + (quote?.amount ?? 0) * line.quantity, 0)
      : null;

  return (
    <div className="flex flex-wrap items-baseline justify-between gap-2 rounded-md bg-muted px-3 py-2 text-sm">
      <span>
        {t('group-size', '{{rooms}} rooms · {{guests}} guests', {
          rooms: format.number(group.totals.rooms),
          guests: format.number(group.totals.guests),
        })}
        {' · '}
        {t('group-nights', '{{count}} nights', {
          count: Math.max(0, daysBetween(dates.from, dates.to)),
        })}
      </span>
      <span className="font-semibold">
        {t('Total')}{' '}
        {currency && total !== null ? <Money amount={total} currency={currency} /> : '—'}
      </span>
    </div>
  );
};
