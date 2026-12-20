import { IconHourglassEmpty } from '@tabler/icons-react';
import { useMutation } from '@tanstack/react-query';
import { Button, useConfirm } from 'erxes-ui';
import { useTranslation } from 'react-i18next';
import { Group } from '~/components/Figures.tsx';
import { useConfirmLabels } from '~/lib/confirm.ts';
import { useAfterChange } from '~/lib/mutate.ts';
import { orpc } from '~/orpc.ts';
import { minutesSince, useWaitText } from '@/restaurant/components/screen/Screen.tsx';
import type { KitchenTicket } from '@/restaurant/types.ts';

/** The most lines one `kitchen.mark` takes. */
const MARK_LIMIT = 200;

const dishesOf = (ticket: KitchenTicket) =>
  ticket.lines.reduce((sum, line) => sum + line.quantity, 0);

/** Marks the tickets' lines served, `MARK_LIMIT` at a time: that takes them off the screen. */
const useClear = (outletId: string) =>
  useMutation({
    mutationFn: async (tickets: KitchenTicket[]) => {
      const lineIds = tickets.flatMap((ticket) => ticket.lines.map((line) => line.id));

      for (let start = 0; start < lineIds.length; start += MARK_LIMIT) {
        await orpc.kitchen.mark.call({
          outletId,
          lineIds: lineIds.slice(start, start + MARK_LIMIT),
          status: 'served',
        });
      }
    },
    ...useAfterChange(),
  });

/**
 * Tickets sent half a day ago or more, which no one is cooking any more: listed apart from the
 * live queue, so its figures and order stay true, and cleared off one by one or all at once.
 */
export const StaleTickets = ({
  tickets,
  outletId,
  now,
  canWork,
}: {
  tickets: KitchenTicket[];
  outletId: string;
  now: Date;
  canWork: boolean;
}) => {
  const { t } = useTranslation('pms');
  const wait = useWaitText();
  const { confirm } = useConfirm();
  const confirmLabels = useConfirmLabels();
  const clear = useClear(outletId);

  const clearAll = canWork && (
    <Button
      variant="outline"
      size="sm"
      disabled={clear.isPending}
      onClick={() =>
        void confirm({
          message: t(
            'kitchen-clear-stale',
            'Take these {{count}} old tickets off the screen? Their dishes count as handed over.',
            { count: tickets.length },
          ),
          options: confirmLabels,
        }).then(() => clear.mutate(tickets))
      }
    >
      {t('Clear all')}
    </Button>
  );

  return (
    <Group
      title={t('kitchen-stale', 'Left from earlier')}
      count={tickets.length}
      icon={IconHourglassEmpty}
      actions={clearAll}
    >
      <ul className="divide-y">
        {tickets.map((ticket) => (
          <li
            key={`${ticket.checkId}-${ticket.sentAt.toISOString()}`}
            className="flex items-center gap-3 px-4 py-2 text-sm"
          >
            <span className="flex min-w-0 flex-1 flex-col">
              <span className="font-medium wrap-anywhere">
                {ticket.tableName
                  ? t('Table {{table}}', { table: ticket.tableName })
                  : ticket.number}
              </span>
              <span className="text-xs text-muted-foreground">
                {t('{{count}} dishes', { count: dishesOf(ticket) })}
              </span>
            </span>
            <span className="text-xs font-medium text-warning-text tabular-nums">
              {wait(minutesSince(ticket.sentAt, now))}
            </span>
            {canWork && (
              <Button
                variant="ghost"
                size="sm"
                disabled={clear.isPending}
                onClick={() => clear.mutate([ticket])}
              >
                {t('Clear')}
              </Button>
            )}
          </li>
        ))}
      </ul>
    </Group>
  );
};
