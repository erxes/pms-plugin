import { IconBed, IconPlus, IconSearch } from '@tabler/icons-react';
import { useMutation } from '@tanstack/react-query';
import { Button, Input, useOpenRecord } from 'erxes-ui';
import { useId, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ErrorText } from '~/components/Page.tsx';
import { useAccess } from '~/lib/access.tsx';
import { useAfterChange } from '~/lib/mutate.ts';
import { RECORDS } from '~/lib/records.ts';
import { useUnsaved } from '~/lib/unsaved.ts';
import { orpc } from '~/orpc.ts';
import type { Outlet } from '@/restaurant/types.ts';
import { parseTables } from '@/restaurant/utils/tables.ts';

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

export const RoomOrderButton = ({
  outlet,
  primary = false,
  disabled,
}: {
  outlet: Outlet;
  primary?: boolean;
  disabled?: boolean;
}) => {
  const { t } = useTranslation('pms');
  const { can, readOnly } = useAccess();
  const { openNew } = useOpenRecord();

  if (!outlet.active || readOnly || !can('pms.service.work')) return null;

  return (
    <Button
      variant={primary ? 'default' : 'outline'}
      disabled={disabled}
      onClick={() => openNew(RECORDS.serviceOrder.type, { propertyId: outlet.propertyId })}
    >
      <IconBed />
      {t('pos-room-order', 'Order to a room')}
    </Button>
  );
};

export const QuickOrders = ({
  outlet,
  term,
  onSearch,
  onSubmit,
  hasTables,
}: {
  outlet: Outlet;
  term: string;
  onSearch: (value: string) => void;
  onSubmit: () => void;
  hasTables: boolean;
}) => {
  const { t } = useTranslation('pms');
  const { can, readOnly } = useAccess();
  const lookup = useId();
  const addTables = !hasTables && outlet.active && !readOnly && can('pms.hall.manage');
  const roomService = outlet.active && !readOnly && can('pms.service.work');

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
          <RoomOrderButton outlet={outlet} primary={!hasTables} />
        </div>
      )}
      {addTables && <AddTables outlet={outlet} />}
    </div>
  );
};
