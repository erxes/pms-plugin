import { IconPlus, IconTrash } from '@tabler/icons-react';
import { useMutation, useQuery } from '@tanstack/react-query';
import { Button, useConfirm } from 'erxes-ui';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { DayText, Money, RowButton } from '../components/Cells.tsx';
import { type Column, DataList } from '../components/DataList.tsx';
import { ErrorText, Section } from '../components/Page.tsx';
import { useAccess } from '../lib/access.tsx';
import type { Outputs, Rate, RoomType } from '../lib/api.ts';
import { useAfterChange } from '../lib/mutate.ts';
import { orpc } from '../orpc.ts';
import { RateSheet, useWeekdayName } from './RateSheet.tsx';

type Plan = Outputs['ratePlan']['get'];

interface Context {
  currency: string;
  typeNames: Map<string, string>;
  adjust: number | null;
  edit: ((rate: Rate) => void) | null;
}

const Season = ({ rate }: { rate: Rate }) => {
  const { t } = useTranslation('pms');
  const nameOf = useWeekdayName();
  const days = rate.daysOfWeek?.map(nameOf).join(', ');

  return (
    <span className="flex flex-col">
      <span>
        {rate.dateFrom || rate.dateTo ? (
          <>
            <DayText value={rate.dateFrom} /> – <DayText value={rate.dateTo} />
          </>
        ) : (
          t('All year')
        )}
      </span>
      {days && <span className="text-xs text-muted-foreground">{days}</span>}
    </span>
  );
};

const RemoveButton = ({ rate }: { rate: Rate }) => {
  const { t } = useTranslation('pms');
  const { confirm } = useConfirm();
  const remove = useMutation(orpc.rate.remove.mutationOptions(useAfterChange()));

  return (
    <Button
      variant="ghost"
      size="icon"
      aria-label={t('Remove price')}
      disabled={remove.isPending}
      onClick={() =>
        void confirm({ message: t('Remove this price?') }).then(() =>
          remove.mutate({ id: rate.id }),
        )
      }
    >
      <IconTrash />
    </Button>
  );
};

const adjusted = (amount: number, adjust: number) =>
  Math.max(Math.round(amount * (1 + adjust / 100)), 0);

const columnsOf = ({ currency, typeNames, adjust, edit }: Context): Column<Rate>[] => [
  {
    header: 'Room type',
    cell: (row) => {
      const name = typeNames.get(row.roomTypeId) ?? '';

      return edit ? <RowButton onClick={() => edit(row)}>{name}</RowButton> : name;
    },
  },
  { header: 'Season', cell: (row) => <Season rate={row} /> },
  { header: 'Price', cell: (row) => <Money amount={row.amount} currency={currency} /> },
  ...(adjust === null
    ? []
    : [
        {
          header: 'This plan',
          cell: (row: Rate) => <Money amount={adjusted(row.amount, adjust)} currency={currency} />,
        },
      ]),
  { header: 'Extra adult', cell: (row) => <Money amount={row.extraAdult} currency={currency} /> },
  { header: 'Extra child', cell: (row) => <Money amount={row.extraChild} currency={currency} /> },
  ...(edit ? [{ header: ' ', cell: (row: Rate) => <RemoveButton rate={row} /> }] : []),
];

export const RateRules = ({
  plan,
  roomTypes,
  currency,
}: {
  plan: Plan;
  roomTypes: RoomType[];
  currency: string;
}) => {
  const { t } = useTranslation('pms');
  const { can } = useAccess();
  const [editing, setEditing] = useState<Rate | 'new' | null>(null);
  const input = { ratePlanId: plan.parentId ?? plan.id };
  const rates = useQuery(orpc.rate.list.queryOptions({ input }));
  const manage = !plan.parentId && can('pms.rate.manage');

  return (
    <Section
      title={plan.parentId ? t('Prices of the parent plan') : t('Prices')}
      actions={
        manage && (
          <Button variant="outline" size="sm" onClick={() => setEditing('new')}>
            <IconPlus />
            {t('Add price')}
          </Button>
        )
      }
    >
      <ErrorText error={rates.error} />
      <DataList
        rows={rates.data?.items ?? []}
        rowKey={(row) => row.id}
        columns={columnsOf({
          currency,
          typeNames: new Map(roomTypes.map((type) => [type.id, type.name])),
          adjust: plan.parentId ? plan.adjustPercent : null,
          edit: manage ? setEditing : null,
        })}
        empty={rates.isPending ? t('Loading…') : t('No prices yet')}
      />
      <RateSheet
        ratePlanId={plan.id}
        rate={editing === 'new' || editing === null ? undefined : editing}
        roomTypes={roomTypes}
        currency={currency}
        open={editing !== null}
        onClose={() => setEditing(null)}
      />
    </Section>
  );
};
