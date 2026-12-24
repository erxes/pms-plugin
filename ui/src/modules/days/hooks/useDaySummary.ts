import { useTranslation } from 'react-i18next';
import { useLabel } from '~/lib/format.ts';
import { useExceptionText } from '@/days/hooks/useAuditText.ts';
import type { Audit } from '@/days/types.ts';
import type { CsvCell } from '@/reports/utils/csv.ts';
import { reportAmount } from '@/reports/utils/reportAmount.ts';

/**
 * The day's summary as rows of section, figure, value and currency, the first row naming them:
 * the figures the close kept, its reconciliation and its exceptions. The download and the print
 * both show these rows.
 */
export const useDaySummary = () => {
  const { t } = useTranslation('pms');
  const label = useLabel();
  const exceptionText = useExceptionText();

  return ({ figures, reconciliation, exceptions, currency }: Audit): CsvCell[][] => {
    const amount = (value: number | null) => reportAmount(value, currency);
    const rooms = t('Rooms');
    const revenue = t('Revenue');
    const movement = t('Guests');
    const reconcile = t('Reconciliation');
    const warnings = t('Exceptions');

    return [
      [t('Section'), t('Metric'), t('Value'), t('Currency')],
      [rooms, t('Rooms available'), figures.rooms, null],
      [rooms, t('Rooms sold'), figures.sold, null],
      [rooms, t('Overstays'), figures.overstays, null],
      [rooms, t('Occupancy'), figures.occupancy, '%'],
      [rooms, t('ADR'), amount(figures.adr), currency],
      [rooms, t('RevPAR'), amount(figures.revPar), currency],
      [revenue, t('Room revenue'), amount(figures.roomRevenue), currency],
      [revenue, t('Restaurant, with tax'), amount(figures.restaurant), currency],
      [revenue, t('Charged'), amount(figures.revenue), currency],
      [revenue, t('Paid'), amount(figures.paid), currency],
      [movement, t('Arrivals'), figures.arrivals, null],
      [movement, t('Departures'), figures.departures, null],
      [movement, t('No-show'), figures.noShows, null],
      ...(reconciliation
        ? [
            [reconcile, t('Room charges posted'), amount(reconciliation.rooms.posted), currency],
            [reconcile, t('By the rates'), amount(reconciliation.rooms.expected), currency],
            [
              reconcile,
              t('Restaurant to rooms, with tax'),
              amount(reconciliation.restaurant.toRooms),
              currency,
            ],
            [reconcile, t('Billed, with tax'), amount(reconciliation.restaurant.billed), currency],
            [
              reconcile,
              t('Restaurant bills paid'),
              amount(reconciliation.restaurant.paid),
              currency,
            ],
            ...reconciliation.payments.flatMap((payment) => [
              [t('Payments'), label(payment.method), amount(payment.recorded), currency],
              [
                t('Payments'),
                `${label(payment.method)} · ${t('On cash shifts')}`,
                amount(payment.onShifts),
                currency,
              ],
            ]),
            [reconcile, t('Expected'), amount(reconciliation.cash.expected), currency],
            [reconcile, t('Cash counted'), amount(reconciliation.cash.counted), currency],
          ]
        : []),
      ...exceptions.map((exception) => [
        warnings,
        exceptionText(exception.kind).title,
        exception.amount === null ? exception.count : amount(exception.amount),
        exception.amount === null ? null : currency,
      ]),
    ];
  };
};
