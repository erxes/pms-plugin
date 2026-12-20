import { IconBed, IconPlus, IconSearch } from '@tabler/icons-react';
import { useMutation } from '@tanstack/react-query';
import { Button, Combobox, Input, Popover } from 'erxes-ui';
import { useId, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ErrorText } from '~/components/Page.tsx';
import { useAccess } from '~/lib/access.tsx';
import { useAfterChange } from '~/lib/mutate.ts';
import { useUnsaved } from '~/lib/unsaved.ts';
import { orpc } from '~/orpc.ts';
import type { Outlet } from '@/restaurant/types.ts';
import { parseTables } from '@/restaurant/utils/tables.ts';
import { StayList } from '@/services/components/orders/StayList.tsx';

const AddTables = ({ outlet }: { outlet: Outlet }) => {
  const { t } = useTranslation('pms');
  const numbersId = useId();
  const [numbers, setNumbers] = useState('');

  const add = useMutation(
    orpc.outlet.addTables.mutationOptions(useAfterChange(() => setNumbers(''))),
  );

  const tableNumbers = parseTables(numbers);

  useUnsaved(numbers !== '');

  return (
    <form
      className="flex flex-wrap items-end gap-2"
      onSubmit={(event) => {
        event.preventDefault();

        if (tableNumbers.length && !add.isPending)
          add.mutate({ outletId: outlet.id, names: tableNumbers, hallName: t('Main hall') });
      }}
    >
      <div className="min-w-0 space-y-1">
        <label htmlFor={numbersId} className="block text-sm font-medium">
          {t('pos-table-numbers', 'Table numbers')}
        </label>
        <Input
          id={numbersId}
          placeholder="1-12"
          value={numbers}
          onChange={(event) => setNumbers(event.target.value)}
        />
      </div>
      <Button type="submit" variant="outline" disabled={!tableNumbers.length || add.isPending}>
        <IconPlus />
        {t('pos-add-tables', 'Add tables')}
      </Button>
      <ErrorText error={add.error} />
    </form>
  );
};

/**
 * Room service from the till: picks a guest in the house and opens a check for their room, with
 * no table, so the outlet's menu, kitchen and room charge work as at a table.
 */
export const RoomOrderButton = ({
  outlet,
  primary = false,
  disabled = false,
  onPick,
}: {
  outlet: Outlet;
  primary?: boolean;
  disabled?: boolean;
  onPick: (checkId: string) => void;
}) => {
  const { t } = useTranslation('pms');
  const { can, readOnly } = useAccess();
  const [open, setOpen] = useState(false);

  const start = useMutation(
    orpc.check.open.mutationOptions(
      useAfterChange(({ id }) => {
        setOpen(false);
        onPick(id);
      }),
    ),
  );

  if (!outlet.active || readOnly || !can('pms.check.work')) return null;

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <Popover.Trigger
        render={
          <Button
            variant={primary ? 'default' : 'outline'}
            disabled={disabled || start.isPending}
          />
        }
      >
        <IconBed />
        {t('pos-room-order', 'Order to a room')}
      </Popover.Trigger>
      <Combobox.Content>
        <StayList
          checkAt={outlet.propertyId}
          onPick={(stay) => {
            if (stay)
              start.mutate({ outletId: outlet.id, roomReservationId: stay.id, covers: null });
          }}
        />
        <ErrorText error={start.error} />
      </Combobox.Content>
    </Popover>
  );
};

export const QuickOrders = ({
  outlet,
  term,
  onSearch,
  onSubmit,
  onPick,
  hasTables,
}: {
  outlet: Outlet;
  term: string;
  onSearch: (value: string) => void;
  onSubmit: () => void;
  onPick: (checkId: string) => void;
  hasTables: boolean;
}) => {
  const { t } = useTranslation('pms');
  const { can, readOnly } = useAccess();
  const lookup = useId();
  const addTables = !hasTables && outlet.active && !readOnly && can('pms.hall.manage');
  const roomService = outlet.active && !readOnly && can('pms.check.work');

  return (
    <div className="flex flex-col gap-3">
      {(hasTables || roomService) && (
        <div className="flex flex-wrap items-end gap-2">
          {hasTables && (
            <form
              className="flex min-w-0 flex-wrap items-end gap-2"
              onSubmit={(event) => {
                event.preventDefault();
                onSubmit();
              }}
            >
              <div className="min-w-0 space-y-1">
                <label htmlFor={lookup} className="block text-sm font-medium">
                  {t('pos-table-number', 'Table number')}
                </label>
                <Input
                  id={lookup}
                  type="search"
                  placeholder={t('pos-find-table', 'Enter a table number or name')}
                  value={term}
                  onChange={(event) => onSearch(event.target.value)}
                />
              </div>
              <Button type="submit" variant="outline" disabled={!term.trim()}>
                <IconSearch />
                {t('pos-find-check', 'Open table')}
              </Button>
            </form>
          )}
          <RoomOrderButton outlet={outlet} primary={!hasTables} onPick={onPick} />
        </div>
      )}
      {addTables && <AddTables outlet={outlet} />}
    </div>
  );
};
