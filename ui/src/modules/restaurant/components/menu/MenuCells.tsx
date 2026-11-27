import { IconToolsKitchen2 } from '@tabler/icons-react';
import { useMutation } from '@tanstack/react-query';
import { fromAmountInput, Input, RecordTableInlineCell, Switch, toAmountInput } from 'erxes-ui';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Money } from '~/components/Cells.tsx';
import { useAfterChange } from '~/lib/mutate.ts';
import { orpc } from '~/orpc.ts';
import { imageUrl } from '@/services/utils/serviceImages.ts';
import { useDietaryNames } from '@/restaurant/components/MenuItemDish.tsx';
import type { OutletItem } from '@/restaurant/types.ts';

/** The dish's picture beside its name, which opens it. */
export const DishCell = ({ item, onOpen }: { item: OutletItem; onOpen: () => void }) => (
  <RecordTableInlineCell className="h-auto min-h-8">
    <span className="mr-2 flex size-6 flex-none items-center justify-center overflow-hidden rounded-sm bg-muted">
      {item.imageId ? (
        <img src={imageUrl(item.imageId)} alt="" className="size-full object-cover" />
      ) : (
        <IconToolsKitchen2 className="size-3.5 text-muted-foreground" aria-hidden />
      )}
    </span>
    <RecordTableInlineCell.Anchor
      className="h-auto min-w-0 max-w-full whitespace-normal"
      onClick={onOpen}
    >
      <span className="min-w-0 py-0.5 leading-tight wrap-anywhere">{item.name}</span>
    </RecordTableInlineCell.Anchor>
  </RecordTableInlineCell>
);

/** The price at a click: typed in place, saved on Enter or when left, Escape keeps it. */
export const PriceCell = ({ item, editable }: { item: OutletItem; editable: boolean }) => {
  const { t } = useTranslation('pms');
  const [editing, setEditing] = useState(false);
  const update = useMutation(orpc.outlet.updateItem.mutationOptions(useAfterChange()));

  const save = (typed: string) => {
    setEditing(false);

    const price = fromAmountInput(typed, item.currency);

    if (typed && price !== item.price) update.mutate({ id: item.id, price });
  };

  return (
    <RecordTableInlineCell className="justify-end">
      {editing ? (
        <Input
          aria-label={t('Price')}
          inputMode="decimal"
          defaultValue={toAmountInput(item.price, item.currency)}
          ref={(input) => input?.focus()}
          onBlur={(event) => save(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === 'Enter') save(event.currentTarget.value);

            if (event.key === 'Escape') setEditing(false);
          }}
        />
      ) : (
        <button
          type="button"
          className="rounded-sm px-1 tabular-nums hover:bg-accent disabled:hover:bg-transparent"
          disabled={!editable}
          onClick={() => setEditing(true)}
        >
          <Money amount={item.price} currency={item.currency} />
          <span className="sr-only"> {t('Change the price of {{name}}', { name: item.name })}</span>
        </button>
      )}
    </RecordTableInlineCell>
  );
};

/** On sale or off, at a click. */
export const SaleCell = ({ item, editable }: { item: OutletItem; editable: boolean }) => {
  const { t } = useTranslation('pms');
  const toggle = useMutation(orpc.outlet.updateItem.mutationOptions(useAfterChange()));

  return (
    <RecordTableInlineCell>
      <Switch
        aria-label={t('{{name}} on sale', { name: item.name })}
        checked={item.active}
        disabled={!editable || toggle.isPending}
        onCheckedChange={(active) => toggle.mutate({ id: item.id, active })}
      />
    </RecordTableInlineCell>
  );
};

export const DietaryCell = ({ item }: { item: OutletItem }) => {
  const names = useDietaryNames();

  return (
    <RecordTableInlineCell className="h-auto min-h-8">
      <span className="flex flex-wrap gap-1 py-1">
        {item.dietary.map((tag) => (
          <span key={tag} className="rounded-sm bg-muted px-1.5 text-xs">
            {names[tag]}
          </span>
        ))}
      </span>
    </RecordTableInlineCell>
  );
};
