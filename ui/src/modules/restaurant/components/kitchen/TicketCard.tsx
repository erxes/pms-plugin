import { TZDate } from '@date-fns/tz';
import { IconAlertTriangle, IconClock, IconUsers } from '@tabler/icons-react';
import { Button, Checkbox, cn, useFormat } from 'erxes-ui';
import { Section } from '~/components/Section.tsx';
import { useTranslation } from 'react-i18next';
import { minutesSince, useWaitText } from '@/restaurant/components/screen/Screen.tsx';
import type { KitchenTicket } from '@/restaurant/types.ts';
import { lateAfter, type WaitTone, waitTone } from '@/restaurant/utils/tickets.ts';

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

/** Plain, amber from ten minutes, red from twenty (or the slowest dish's time when longer). */
const toneOf = (ticket: KitchenTicket, now: Date): WaitTone =>
  waitTone(waitedOf(ticket, now), lateAfter(ticket.lines));

const BADGES: Record<WaitTone, string> = {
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

/** The ticket's minutes: a late one also says so and shows a warning, not only its colour. */
const WaitBadge = ({ ticket, now }: { ticket: KitchenTicket; now: Date }) => {
  const { t } = useTranslation('pms');
  const wait = useWaitText();
  const tone = toneOf(ticket, now);
  const Icon = tone === 'late' ? IconAlertTriangle : IconClock;

  return (
    <span
      className={cn(
        'flex flex-none items-center gap-1 rounded-md px-2 py-0.5 text-sm font-semibold tabular-nums',
        BADGES[tone],
      )}
    >
      <Icon className="size-3.5" aria-hidden />
      {tone === 'late' && <span className="sr-only">{t('Overdue')}</span>}
      {wait(waitedOf(ticket, now))}
    </span>
  );
};

/** When the ticket went to the kitchen, its check's number when it has a place, and covers. */
const Sent = ({ ticket, timezone }: { ticket: KitchenTicket; timezone: string }) => {
  const format = useFormat();
  const sentAt = new TZDate(new Date(ticket.sentAt).getTime(), timezone);

  return (
    <span className="flex flex-wrap items-center gap-x-2 text-xs">
      {(ticket.tableName || ticket.roomNumber) && <span>{ticket.number}</span>}
      <time dateTime={sentAt.toISOString()}>{format.time(sentAt)}</time>
      {ticket.covers && (
        <span className="flex items-center gap-0.5">
          <IconUsers className="size-3" aria-hidden />
          {ticket.covers}
        </span>
      )}
    </span>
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
 * Its minutes turn amber at ten and red once the wait passes twenty or its slowest dish's time.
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
}) => {
  const place = useTicketPlace();

  return (
    <article aria-label={ticket.tableName || ticket.number} className="min-w-0">
      <Section
        title={place(ticket)}
        description={<Sent ticket={ticket} timezone={timezone} />}
        actions={<WaitBadge ticket={ticket} now={now} />}
        className="flex h-full flex-col"
      >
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
      </Section>
    </article>
  );
};
