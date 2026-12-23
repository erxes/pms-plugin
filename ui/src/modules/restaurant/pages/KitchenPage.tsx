import { useNow } from '~/lib/useNow.ts';
import { IconCashRegister, IconChefHat } from '@tabler/icons-react';
import { useMutation, useQuery } from '@tanstack/react-query';
import { buttonVariants, Card, Skeleton } from 'erxes-ui';
import { useTranslation } from 'react-i18next';
import { Link, useSearchParams } from 'react-router-dom';
import { AreaEmpty } from '~/components/Blank.tsx';
import { Figure, FigureGrid } from '~/components/Figures.tsx';
import { type ActiveProperty, ErrorText, PageBody, ScopedPage } from '~/components/Page.tsx';
import { useAccess } from '~/lib/access.tsx';
import { useAfterChange } from '~/lib/mutate.ts';
import { useProperty } from '~/lib/property.tsx';
import { orpc } from '~/orpc.ts';
import { TicketCard, toneOf, waitedOf } from '@/restaurant/components/kitchen/TicketCard.tsx';
import { RoomOrderCard } from '@/restaurant/components/kitchen/RoomOrderCard.tsx';
import { ServedTickets } from '@/restaurant/components/kitchen/ServedTickets.tsx';
import { StaleTickets } from '@/restaurant/components/kitchen/StaleTickets.tsx';
import { NoOutlets } from '@/restaurant/components/SetUp.tsx';
import {
  FullScreenToggle,
  minutesSince,
  OutletTabs,
  useWaitText,
} from '@/restaurant/components/screen/Screen.tsx';
import { useOutletChoice } from '@/restaurant/hooks/useOutletChoice.ts';
import type { KitchenRoomOrder, KitchenTicket, Outlet } from '@/restaurant/types.ts';
import { DEFAULT_PREP_MINUTES, STALE_MINUTES } from '@/restaurant/utils/tickets.ts';

const KITCHEN_REFRESH_MS = 8000;
const CLOCK_MS = 15_000;

const count = (tickets: KitchenTicket[], status: 'sent' | 'ready') =>
  tickets.reduce(
    (sum, ticket) =>
      sum +
      ticket.lines
        .filter((line) => line.status === status)
        .reduce((dishes, line) => dishes + line.quantity, 0),
    0,
  );

/** The pass in four numbers: tickets up, dishes cooking and ready, and the longest wait. */
const PassFigures = ({
  tickets,
  roomOrders,
  now,
}: {
  tickets: KitchenTicket[];
  roomOrders: KitchenRoomOrder[];
  now: Date;
}) => {
  const { t } = useTranslation('pms');

  const late =
    tickets.filter((ticket) => toneOf(ticket, now) === 'late').length +
    roomOrders.filter((order) =>
      order.wantedAt
        ? now > order.wantedAt
        : minutesSince(order.createdAt, now) >= DEFAULT_PREP_MINUTES,
    ).length;

  const longest = Math.max(
    0,
    ...tickets.map((ticket) => waitedOf(ticket, now)),
    ...roomOrders.map((order) => minutesSince(order.wantedAt ?? order.createdAt, now)),
  );

  const roomsReady = roomOrders.reduce(
    (total, order) => total + (order.status === 'ready' ? order.quantity : 0),
    0,
  );

  const roomsCooking = roomOrders.reduce(
    (total, order) => total + (order.status === 'accepted' ? order.quantity : 0),
    0,
  );

  const wait = useWaitText();

  return (
    <Card>
      <FigureGrid className="grid-cols-2 sm:grid-cols-4">
        <Figure
          label={t('Tickets')}
          value={tickets.length + roomOrders.length}
          hint={late > 0 ? t('{{count}} late', { count: late }) : undefined}
          tone={late > 0 ? 'warning' : 'default'}
        />
        <Figure
          label={t('Cooking')}
          value={t('{{count}} dishes', { count: count(tickets, 'sent') + roomsCooking })}
        />
        <Figure
          label={t('Ready to hand over')}
          value={t('{{count}} dishes', { count: count(tickets, 'ready') + roomsReady })}
        />
        <Figure label={t('Longest wait')} value={wait(longest)} />
      </FigureGrid>
    </Card>
  );
};

const NothingToCook = ({ outlet }: { outlet: Outlet }) => {
  const { t } = useTranslation('pms');

  return (
    <AreaEmpty
      icon={IconChefHat}
      title={t('kitchen-empty-at', 'Nothing to cook at {{outlet}}', { outlet: outlet.name })}
      hint={t(
        'kitchen-empty-hint',
        'Table orders and room service sent to this kitchen appear here.',
      )}
    />
  );
};

const Tickets = ({ outlet, timezone }: { outlet: Outlet; timezone: string }) => {
  const { can } = useAccess();
  const now = useNow(CLOCK_MS);

  const tickets = useQuery({
    ...orpc.kitchen.tickets.queryOptions({ input: { outletId: outlet.id } }),
    refetchInterval: KITCHEN_REFRESH_MS,
  });

  const rooms = useQuery({
    ...orpc.kitchen.roomOrders.queryOptions({ input: { outletId: outlet.id } }),
    refetchInterval: KITCHEN_REFRESH_MS,
  });

  const mark = useMutation(orpc.kitchen.mark.mutationOptions(useAfterChange()));

  if (tickets.isPending || rooms.isPending) return <Skeleton className="m-4 h-64" />;

  const orders = rooms.data ?? [];
  const isStale = (ticket: KitchenTicket) => waitedOf(ticket, now) >= STALE_MINUTES;
  const all = (tickets.data ?? []).filter((ticket) => !isStale(ticket));
  const stale = (tickets.data ?? []).filter(isStale);

  const queue = [
    ...all.map((ticket) => ({
      at: ticket.sentAt,
      card: (
        <TicketCard
          key={`${ticket.checkId}-${ticket.sentAt.toISOString()}`}
          ticket={ticket}
          now={now}
          timezone={timezone}
          canWork={can('pms.kitchen.work')}
          busy={mark.isPending}
          onMark={(lineIds, status) => mark.mutate({ outletId: outlet.id, lineIds, status })}
        />
      ),
    })),
    ...orders.map((order) => ({
      at: order.createdAt,
      card: <RoomOrderCard key={order.id} order={order} outletId={outlet.id} timezone={timezone} />,
    })),
  ].toSorted((left, right) => left.at.getTime() - right.at.getTime());

  return (
    <PageBody width="full" className="min-h-0 flex-1 overflow-y-auto">
      <ErrorText error={tickets.error ?? rooms.error} />
      <PassFigures tickets={all} roomOrders={orders} now={now} />
      {queue.length ? (
        <div className="grid grid-cols-1 items-start gap-3 sm:grid-cols-2 lg:grid-cols-3 2xl:grid-cols-4">
          {queue.map((entry) => entry.card)}
        </div>
      ) : (
        !tickets.error && !rooms.error && <NothingToCook outlet={outlet} />
      )}
      {stale.length > 0 && (
        <StaleTickets
          tickets={stale}
          outletId={outlet.id}
          now={now}
          canWork={can('pms.kitchen.work')}
        />
      )}
      <ServedTickets
        outletId={outlet.id}
        timezone={timezone}
        refetchInterval={KITCHEN_REFRESH_MS}
        canWork={can('pms.kitchen.work')}
      />
    </PageBody>
  );
};

const Kitchen = ({ property }: { property: ActiveProperty }) => {
  const { outlet, query } = useOutletChoice(property.id);

  if (query.error) return <ErrorText error={query.error} />;

  if (query.isPending) return <Skeleton className="m-4 h-56" />;

  return outlet ? (
    <Tickets key={outlet.id} outlet={outlet} timezone={property.timezone} />
  ) : (
    <NoOutlets />
  );
};

const PosLink = () => {
  const { t } = useTranslation('pms');
  const [params] = useSearchParams();
  const outlet = params.get('outlet');

  // A cook's role opens the kitchen only.
  if (!useAccess().can('pms.check.work')) return null;

  return (
    <Link
      to={`/pms/pos${outlet ? `?${new URLSearchParams({ outlet })}` : ''}`}
      className={buttonVariants({ variant: 'outline' })}
    >
      <IconCashRegister />
      {t('Point of sale')}
    </Link>
  );
};

/**
 * The kitchen's page: what each table or room sent, oldest first, until it is handed over, paid
 * or not. Tickets left from half a day ago or more sit apart, below, then what went out in the
 * last hour, to recall.
 */
export const KitchenPage = () => {
  const { t } = useTranslation('pms');
  const scope = useProperty();

  return (
    <ScopedPage
      scope={scope}
      fixed
      icon={IconChefHat}
      crumbs={[{ label: t('Kitchen') }]}
      nav={scope.property && <OutletTabs propertyId={scope.property.id} />}
      actions={
        <>
          <PosLink />
          <FullScreenToggle />
        </>
      }
    >
      {(property) => <Kitchen key={property.id} property={property} />}
    </ScopedPage>
  );
};
