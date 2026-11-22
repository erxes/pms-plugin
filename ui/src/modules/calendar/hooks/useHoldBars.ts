import { TZDate } from '@date-fns/tz';
import { useFormat } from 'erxes-ui';
import { useTranslation } from 'react-i18next';
import type { Bar, CalendarView } from '@/calendar/types/grid.ts';
import { spanOf } from '@/calendar/utils/lanes.ts';

export const useHoldBars = (view: CalendarView, roomTypeId: string) => {
  const { t } = useTranslation('pms');
  const format = useFormat();
  const label = t('Temporary hold');
  const range = { from: view.from, days: view.columns.length };

  return view.grid.holds
    .filter((hold) => hold.roomTypeId === roomTypeId)
    .flatMap((hold): Bar[] => {
      const span = spanOf(range, hold.checkIn, hold.checkOut);

      if (!span) return [];

      const date = format.dateTime(new TZDate(hold.expiresAt.getTime(), view.timezone));
      const expiry = t('calendar-hold-expiry', 'Expires {{date}}', { date });

      return [
        {
          id: hold.id,
          label,
          title: `${label} · ${expiry}`,
          tone: 'temporary_hold',
          to: null,
          ...span,
        },
      ];
    });
};
