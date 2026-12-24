import { useTranslation } from 'react-i18next';
import type { CheckKind, ExceptionKind } from '@/days/utils/auditGroups.ts';

/** Each day close check's name and what clears it; the fix sits on each row. */
export const useCheckText = () => {
  const { t } = useTranslation('pms');

  return (kind: CheckKind) =>
    ({
      open_shifts: {
        title: t('audit-open_shifts', 'Cash shifts still open'),
        hint: t('audit-open_shifts-hint', 'Count and close them: the day cannot close before.'),
      },
      pending_departures: {
        title: t('audit-pending_departures', 'Guests not checked out'),
        hint: t('audit-pending_departures-hint', 'Check them out, or extend the stay.'),
      },
      pending_arrivals: {
        title: t('audit-pending_arrivals', 'Arrivals not checked in'),
        hint: t('audit-pending_arrivals-hint', 'Check them in, or mark them as no-show.'),
      },
      missing_postings: {
        title: t('audit-missing_postings', 'Nights with no room charge'),
        hint: t(
          'audit-missing_postings-hint',
          'A guest stayed the night but their folio has no room charge for it. Post it.',
        ),
      },
      pending_payments: {
        title: t('audit-pending_payments', 'Payments not completed'),
        hint: t('audit-pending_payments-hint', 'Payments still waiting from the day.'),
      },
      unsettled_folios: {
        title: t('audit-unsettled_folios', 'Folios left with a balance'),
        hint: t('audit-unsettled_folios-hint', 'Guests who left without settling the bill.'),
      },
      receipt_errors: {
        title: t('audit-receipt_errors', 'Receipts not sent'),
        hint: t('audit-receipt_errors-hint', 'eBarimt receipts that failed; send them again.'),
      },
      open_checks: {
        title: t('audit-open_checks', 'Restaurant checks left open'),
        hint: t(
          'audit-open_checks-hint',
          'Checks opened before the day ended and still open. Settle or void them.',
        ),
      },
    })[kind];
};

/** Each exception a close keeps: what it is and what to look at. */
export const useExceptionText = () => {
  const { t } = useTranslation('pms');
  const checkText = useCheckText();

  return (kind: ExceptionKind) => {
    switch (kind) {
      case 'pending_payments':
      case 'unsettled_folios':
      case 'receipt_errors':
      case 'open_checks':
        return checkText(kind);
      case 'room_revenue':
        return {
          title: t('exception-room_revenue', 'Room revenue differs from the rates'),
          hint: t(
            'exception-room_revenue-hint',
            'Room charges posted for the day, less what the nightly rates of the guests in house add up to.',
          ),
        };
      case 'restaurant_unpaid':
        return {
          title: t('exception-restaurant_unpaid', 'Restaurant bills not paid'),
          hint: t(
            'exception-restaurant_unpaid-hint',
            'Checks closed on a bill of their own that has not been paid in full.',
          ),
        };
      case 'cash_count':
        return {
          title: t('exception-cash_count', 'Cash count differs'),
          hint: t(
            'exception-cash_count-hint',
            'Cash counted at the shifts closed in the day, less what the drawers should hold.',
          ),
        };
      case 'cash_outside_shifts':
        return {
          title: t('exception-cash_outside_shifts', 'Cash taken outside a shift'),
          hint: t(
            'exception-cash_outside_shifts-hint',
            'Cash payments of the day that no cash shift recorded.',
          ),
        };
    }
  };
};
