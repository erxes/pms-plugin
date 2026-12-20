import { useNow } from '~/lib/useNow.ts';
import { timeIn } from '@pms/api/dates';
import { cn, DropdownMenu, useOpenRecord } from 'erxes-ui';
import { Money } from '~/components/Cells.tsx';
import { useMoneyText } from '~/lib/money.ts';
import { useTranslation } from 'react-i18next';
import { RECORDS } from '~/lib/records.ts';
import {
  TableBadge,
  TableButton,
  TableFrame,
  TableTap,
  TableLabel,
  TableNote,
  TableOutline,
} from '@/restaurant/components/floor/TableShapes.tsx';
import { minutesSince, useWaitText } from '@/restaurant/components/screen/Screen.tsx';
import type { CheckListed, FloorTable, TableBooking } from '@/restaurant/types.ts';
import { TONES, toneOf } from './floorTones.tsx';

export interface FloorActions {
  canOpen: boolean;
  opening: boolean;
  onPick: (checkId: string) => void;
  onOpen: (table: FloorTable | null) => void;
}

/** What a table's mark says: its name for screen readers, the note under it, and its tap. */
const useMarkText = (
  table: FloorTable,
  checks: CheckListed[],
  booking: TableBooking | undefined,
  timezone: string,
) => {
  const { t } = useTranslation('pms');
  const money = useMoneyText();
  const wait = useWaitText();
  const now = useNow();
  const [first] = checks;

  if (first) {
    const total = checks.reduce((sum, check) => sum + check.total, 0);

    return {
      label: t('floor-table-taken', '{{name}}: {{count}} checks, {{total}}', {
        name: table.name,
        count: checks.length,
        total: money(total, first.currency),
      }),
      note: wait(minutesSince(first.createdAt, now)),
    };
  }

  if (booking) {
    const time = timeIn(timezone, booking.startsAt);

    return {
      label: t('floor-table-booked', '{{name}}: booked for {{guest}} at {{time}}', {
        name: table.name,
        guest: booking.guestName,
        time,
      }),
      note: `${time} · ${booking.guestName}`,
    };
  }

  return {
    label: t('floor-table-free', '{{name}}: free, {{seats}} seats', {
      name: table.name,
      seats: table.seats,
    }),
    note: null,
  };
};

/** A table split into several checks: a tap asks which one to open. */
const ChecksAtTable = ({
  table,
  label,
  checks,
  onPick,
}: {
  table: FloorTable;
  label: string;
  checks: CheckListed[];
  onPick: (checkId: string) => void;
}) => {
  const { t } = useTranslation('pms');

  return (
    <TableFrame table={table}>
      <DropdownMenu>
        <DropdownMenu.Trigger render={<TableTap aria-label={label} />} />
        <DropdownMenu.Content>
          <DropdownMenu.Label>{t('floor-pick-check', 'Which check?')}</DropdownMenu.Label>
          {checks.map((check) => (
            <DropdownMenu.Item key={check.id} onClick={() => onPick(check.id)}>
              <span className="flex-1">{check.number}</span>
              <span className="text-muted-foreground tabular-nums">
                <Money amount={check.total} currency={check.currency} />
              </span>
            </DropdownMenu.Item>
          ))}
        </DropdownMenu.Content>
      </DropdownMenu>
    </TableFrame>
  );
};

/**
 * A table on the plan, coloured by its checks or a booking within the hour, badged with its
 * covers and noted with how long its first check has sat or whom it is booked for. A tap opens
 * its check (asking which when it was split), its booking, or a new check.
 */
export const TableMark = ({
  table,
  checks,
  booking,
  timezone,
  actions,
}: {
  table: FloorTable;
  checks: CheckListed[];
  booking: TableBooking | undefined;
  timezone: string;
  actions: FloorActions;
}) => {
  const { open } = useOpenRecord();
  const tone = TONES[toneOf(checks, Boolean(booking))];
  const { label, note } = useMarkText(table, checks, booking, timezone);
  const [first] = checks;
  const covers = checks.reduce((sum, check) => sum + (check.covers ?? 0), 0);

  const tap = () => {
    if (first) actions.onPick(first.id);
    else if (booking) open({ contentType: RECORDS.tableBooking.type, contentId: booking.id });
    else actions.onOpen(table);
  };

  const split = checks.length > 1;

  return (
    <g className="group">
      <TableOutline
        table={table}
        className={cn(tone.table, 'group-hover:opacity-80 group-focus-within:stroke-ring')}
      />
      <TableLabel table={table} label={table.name} className={tone.label} />
      {note && <TableNote table={table} text={note} className={tone.label} />}
      {split ? (
        <ChecksAtTable table={table} label={label} checks={checks} onPick={actions.onPick} />
      ) : (
        <TableButton
          table={table}
          label={label}
          disabled={!first && !booking && (!actions.canOpen || actions.opening)}
          onClick={tap}
        />
      )}
      {covers > 0 && <TableBadge table={table} count={covers} className={tone.badge} />}
    </g>
  );
};
