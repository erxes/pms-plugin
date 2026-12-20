import { TZDate } from '@date-fns/tz';
import { IconUsers } from '@tabler/icons-react';
import { Button, Checkbox, useFormat } from 'erxes-ui';
import { useTranslation } from 'react-i18next';
import { minutesSince, useWaitText } from '@/restaurant/components/screen/Screen.tsx';
import type { KitchenTicket } from '@/restaurant/types.ts';
import { lateAfter } from '@/restaurant/utils/tickets.ts';

type Line = KitchenTicket['lines'][number];

/** Whom a ticket is for: its table, the room it goes up to, or its check's number. */
export const useTicketPlace = () => {
  const { t } = useTranslation('pms');

  return (ticket: Pick<KitchenTicket, 'tableName' | 'roomNumber' | 'number'>) => {
    if (ticket.tableName) return t('Table {{table}}', { table: ticket.tableName });

    return ticket.roomNumber ? t('Room {{number}}', { number: ticket.roomNumber }) : ticket.number;
  };
};

/** The minutes since the ticket went to the kitchen. */
export const waitedOf = (ticket: KitchenTicket, now: Date) => minutesSince(ticket.sentAt, now);

type Tone = 'fresh' | 'close' | 'late';

/** Fresh, close to its time (three quarters of it) or late. */
export const toneOf = (ticket: KitchenTicket, now: Date): Tone => {
  const waited = waitedOf(ticket, now);
  const limit = lateAfter(ticket.lines);

  if (waited >= limit) return 'late';

  return waited >= limit * 0.75 ? 'close' : 'fresh';
};

const STRIPES: Record<Tone, string> = {
  fresh: 'border-t-border',
  close: 'border-t-warning',
  late: 'border-t-destructive',
};

const BADGES: Record<Tone, string> = {
  fresh: 'bg-muted text-muted-foreground',
  close: 'bg-warning/15 text-warning-text',
  late: 'bg-destructive/10 text-destructive',
};

const LineRow = ({
  line,
  busy,
  onToggle,
}: {
  line: Line;
  busy: boolean;
  onToggle: (() => void) | null;
}) => {
  const ready = line.status === 'ready';

  return (
    <li>
      <label className="flex w-full cursor-pointer items-start gap-2.5 px-3 py-1.5 text-sm hover:bg-accent has-disabled:cursor-default has-disabled:hover:bg-transparent">
        <Checkbox
          className="mt-0.5"
          checked={ready}
          disabled={!onToggle || busy}
          onCheckedChange={() => onToggle?.()}
        />
        <span className="w-5 flex-none font-semibold tabular-nums">{line.quantity}</span>
        {/* A cooked dish is struck through and muted, not faded, so it stays readable. */}
        <span className={`flex min-w-0 flex-1 flex-col ${ready ? 'text-muted-foreground' : ''}`}>
          <span className={`font-medium wrap-anywhere ${ready ? 'line-through' : ''}`}>
            {line.name}
          </span>
          {line.note && (
            <span
              className={`text-xs font-medium wrap-anywhere ${ready ? '' : 'text-warning-text'}`}
            >
              {line.note}
            </span>
          )}
        </span>
      </label>
    </li>
  );
};

type Mark = (lineIds: string[], status: 'sent' | 'ready' | 'served') => void;

const Heading = ({
  ticket,
  now,
  timezone,
}: {
  ticket: KitchenTicket;
  now: Date;
  timezone: string;
}) => {
  const format = useFormat();
  const wait = useWaitText();
  const place = useTicketPlace();
  const sentAt = new TZDate(new Date(ticket.sentAt).getTime(), timezone);

  return (
    <header className="flex items-start justify-between gap-2 border-b px-3 py-2">
      <div className="min-w-0">
        <h2 className="text-sm font-semibold wrap-anywhere">{place(ticket)}</h2>
        <p className="flex flex-wrap items-center gap-x-2 text-xs text-muted-foreground">
          {(ticket.tableName || ticket.roomNumber) && <span>{ticket.number}</span>}
          <time dateTime={sentAt.toISOString()}>{format.time(sentAt)}</time>
          {ticket.covers && (
            <span className="flex items-center gap-0.5">
              <IconUsers className="size-3" aria-hidden />
              {ticket.covers}
            </span>
          )}
        </p>
      </div>
      <span
        className={`flex-none rounded-sm px-1.5 text-xs font-semibold tabular-nums ${BADGES[toneOf(ticket, now)]}`}
      >
        {wait(waitedOf(ticket, now))}
      </span>
    </header>
  );
};

/** Marks what is still cooking ready, then hands the ready dishes over. */
const Bump = ({ ticket, busy, onMark }: { ticket: KitchenTicket; busy: boolean; onMark: Mark }) => {
  const { t } = useTranslation('pms');
  const cooking = ticket.lines.filter((line) => line.status === 'sent');
  const ready = ticket.lines.filter((line) => line.status === 'ready');

  return (
    <footer className="border-t p-2">
      {cooking.length ? (
        <Button
          className="w-full"
          disabled={busy}
          onClick={() =>
            onMark(
              cooking.map((line) => line.id),
              'ready',
            )
          }
        >
          {t('All ready')}
        </Button>
      ) : (
        <Button
          variant="secondary"
          className="w-full"
          disabled={busy || !ready.length}
          onClick={() =>
            onMark(
              ready.map((line) => line.id),
              'served',
            )
          }
        >
          {t('Handed over')}
        </Button>
      )}
    </footer>
  );
};

/**
 * One send of a table to the kitchen: tick a dish when it is cooked, then hand the ticket over.
 * Its top edge and its minutes warm as the wait nears its slowest dish's time.
 */
export const TicketCard = ({
  ticket,
  now,
  timezone,
  canWork,
  busy,
  onMark,
}: {
  ticket: KitchenTicket;
  now: Date;
  timezone: string;
  canWork: boolean;
  busy: boolean;
  onMark: Mark;
}) => (
  <article
    aria-label={ticket.tableName || ticket.number}
    className={`flex flex-col overflow-hidden rounded-lg border border-t-4 bg-background shadow-xs ${STRIPES[toneOf(ticket, now)]}`}
  >
    <Heading ticket={ticket} now={now} timezone={timezone} />
    <ul className="flex flex-1 flex-col py-1">
      {ticket.lines.map((line) => (
        <LineRow
          key={line.id}
          line={line}
          busy={busy}
          onToggle={
            canWork ? () => onMark([line.id], line.status === 'ready' ? 'sent' : 'ready') : null
          }
        />
      ))}
    </ul>
    {canWork && <Bump ticket={ticket} busy={busy} onMark={onMark} />}
  </article>
);
