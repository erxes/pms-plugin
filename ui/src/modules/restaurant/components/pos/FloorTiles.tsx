import { useNow } from '~/lib/useNow.ts';
import type { FloorActions } from './FloorTableMark.tsx';
import { IconBellRinging, IconPaperBag, IconUsers } from '@tabler/icons-react';
import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { Money } from '~/components/Cells.tsx';
import { Section, withCount } from '~/components/Section.tsx';
import { minutesSince, useWaitText } from '@/restaurant/components/screen/Screen.tsx';
import type { CheckListed, OutletTable } from '@/restaurant/types.ts';

const TILE =
  'flex min-h-20 flex-col justify-between gap-1.5 rounded-lg border p-2.5 text-left text-sm transition-colors focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none disabled:opacity-50';

/** How long a table has sat: "45 min", "2 h 4 min". */
const Waited = ({ since }: { since: Date }) => useWaitText()(minutesSince(since, useNow()));

const Seats = ({ count }: { count: number | null }) =>
  count ? (
    <span className="flex shrink-0 items-center gap-1 text-xs text-muted-foreground">
      <IconUsers className="size-3.5" aria-hidden />
      {count}
    </span>
  ) : null;

export const BusyTile = ({
  label,
  check,
  onPick,
}: {
  label: string;
  check: CheckListed;
  onPick: () => void;
}) => {
  const { t } = useTranslation('pms');

  return (
    <button
      type="button"
      className={`${TILE} border-primary/40 bg-primary/5 hover:bg-primary/10`}
      onClick={onPick}
    >
      <span className="flex items-start justify-between gap-2">
        <span className="min-w-0 font-semibold wrap-anywhere">{label}</span>
        <span className="shrink-0 text-xs text-muted-foreground tabular-nums">
          <Waited since={check.createdAt} />
        </span>
      </span>
      {(check.ready > 0 || check.unsent > 0) && (
        <span className="flex flex-wrap items-center gap-1 text-xs">
          {check.ready > 0 && (
            <span className="flex items-center gap-1 rounded-sm bg-success/15 px-1.5 font-medium text-success-text">
              <IconBellRinging className="size-3" aria-hidden />
              {t('{{count}} ready', { count: check.ready })}
            </span>
          )}
          {check.unsent > 0 && (
            <span className="rounded-sm bg-warning/15 px-1.5 font-medium text-warning-text">
              {t('{{count}} not sent', { count: check.unsent })}
            </span>
          )}
        </span>
      )}
      <span className="flex flex-wrap items-end justify-between gap-x-2 gap-y-1">
        <span className="min-w-0 font-medium tabular-nums">
          <Money amount={check.total} currency={check.currency} />
        </span>
        <Seats count={check.covers} />
      </span>
    </button>
  );
};

export const FreeTile = ({
  table,
  disabled,
  onOpen,
}: {
  table: OutletTable;
  disabled: boolean;
  onOpen: () => void;
}) => {
  const { t } = useTranslation('pms');

  return (
    <button
      type="button"
      className={`${TILE} bg-background hover:border-primary/40 hover:bg-accent`}
      disabled={disabled}
      onClick={onOpen}
    >
      <span className="font-semibold wrap-anywhere">{table.name}</span>
      <span className="flex flex-wrap items-end justify-between gap-x-2 gap-y-1 text-muted-foreground">
        {t('Free')}
        <Seats count={table.seats} />
      </span>
    </button>
  );
};

/** Six tiles a row only from 1280px: on a 1024px till a tile keeps room for its total. */
const GRID =
  'grid grid-cols-2 gap-2 p-3 sm:grid-cols-3 md:grid-cols-4 xl:grid-cols-6 2xl:grid-cols-8';

export const Area = ({
  name,
  count,
  children,
}: {
  name: string;
  count: number;
  children: ReactNode;
}) => (
  <section aria-label={name}>
    <Section title={withCount(name, count)}>
      <div className={GRID}>{children}</div>
    </Section>
  </section>
);

export const WithoutATable = ({
  checks,
  actions,
}: {
  checks: CheckListed[];
  actions: FloorActions;
}) => {
  const { t } = useTranslation('pms');

  return (
    <Area name={t('Without a table')} count={checks.length}>
      {checks.map((check) => (
        <BusyTile
          key={check.id}
          label={
            check.roomReservationId
              ? t('Room {{number}}', { number: check.roomNumber ?? '' })
              : check.tableName || check.number
          }
          check={check}
          onPick={() => actions.onPick(check.id)}
        />
      ))}
      {actions.canOpen && (
        <button
          type="button"
          className={`${TILE} items-center justify-center border-dashed bg-background text-muted-foreground hover:bg-accent`}
          disabled={actions.opening}
          onClick={() => actions.onOpen(null)}
        >
          <IconPaperBag className="size-5" aria-hidden />
          {t('Takeaway or counter')}
        </button>
      )}
    </Area>
  );
};
