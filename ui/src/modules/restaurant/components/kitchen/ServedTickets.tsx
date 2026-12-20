import { TZDate } from '@date-fns/tz';
import { IconArrowBackUp, IconHistory } from '@tabler/icons-react';
import { useMutation, useQuery } from '@tanstack/react-query';
import { Button, useFormat } from 'erxes-ui';
import { useTranslation } from 'react-i18next';
import { Group } from '~/components/Figures.tsx';
import { useAfterChange } from '~/lib/mutate.ts';
import { orpc } from '~/orpc.ts';
import type { KitchenTicket } from '@/restaurant/types.ts';
import { useTicketPlace } from './TicketCard.tsx';

/** When the ticket's last dish went out. */
const servedAtOf = (ticket: KitchenTicket) =>
  Math.max(...ticket.lines.map((line) => line.servedAt?.getTime() ?? 0));

/**
 * What the kitchen handed over in the last hour, newest first, so a dish bumped by mistake goes
 * back on the pass with one tap, as a kitchen display's recall does.
 */
export const ServedTickets = ({
  outletId,
  timezone,
  refetchInterval,
  canWork,
}: {
  outletId: string;
  timezone: string;
  refetchInterval: number;
  canWork: boolean;
}) => {
  const { t } = useTranslation('pms');
  const format = useFormat();
  const place = useTicketPlace();

  const served = useQuery({
    ...orpc.kitchen.served.queryOptions({ input: { outletId } }),
    refetchInterval,
  });

  const recall = useMutation(orpc.kitchen.mark.mutationOptions(useAfterChange()));
  const tickets = served.data ?? [];

  if (!tickets.length) return null;

  return (
    <Group
      title={t('kitchen-served', 'Handed over in the last hour')}
      count={tickets.length}
      icon={IconHistory}
    >
      <ul className="divide-y">
        {tickets.map((ticket) => (
          <li
            key={`${ticket.checkId}-${ticket.sentAt.toISOString()}`}
            className="flex items-center gap-3 px-4 py-2 text-sm"
          >
            <span className="flex min-w-0 flex-1 flex-col">
              <span className="font-medium wrap-anywhere">{place(ticket)}</span>
              <span className="text-xs text-muted-foreground wrap-anywhere">
                {ticket.lines.map((line) => `${line.quantity}× ${line.name}`).join(', ')}
              </span>
            </span>
            <span className="text-xs text-muted-foreground tabular-nums">
              {format.time(new TZDate(servedAtOf(ticket), timezone))}
            </span>
            {canWork && (
              <Button
                variant="ghost"
                size="sm"
                disabled={recall.isPending}
                onClick={() =>
                  recall.mutate({
                    outletId,
                    lineIds: ticket.lines.map((line) => line.id),
                    status: 'ready',
                  })
                }
              >
                <IconArrowBackUp />
                {t('kitchen-recall', 'Back to the pass')}
              </Button>
            )}
          </li>
        ))}
      </ul>
    </Group>
  );
};
