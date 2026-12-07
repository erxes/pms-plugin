import { IconClock, IconLeaf } from '@tabler/icons-react';
import { useMutation, useQuery } from '@tanstack/react-query';
import { Button, fromAmountInput, PanelFormRow, useOpenRecord } from 'erxes-ui';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { RowAmount } from '~/components/AmountRow.tsx';
import { Money, RowButton } from '~/components/Cells.tsx';
import { ErrorText } from '~/components/Page.tsx';
import { DetailRow, DetailSection, RowInput, RowSelect } from '~/components/Panel.tsx';
import { RecordRows } from '~/components/RecordRows.tsx';
import { TextRow } from '~/components/TextRow.tsx';
import { FIELD_ICONS } from '~/lib/fieldIcons.ts';
import { useAfterChange } from '~/lib/mutate.ts';
import { RECORDS } from '~/lib/records.ts';
import { orpc } from '~/orpc.ts';
import {
  DIETARY_TAGS,
  type DietaryTag,
  type OutletItem,
  type SaveMenuItem,
} from '@/restaurant/types.ts';

export const useDietaryNames = (): Record<DietaryTag, string> => {
  const { t } = useTranslation('pms');

  return {
    vegetarian: t('Vegetarian'),
    vegan: t('Vegan'),
    spicy: t('Spicy'),
    gluten_free: t('Gluten free'),
    nuts: t('Contains nuts'),
  };
};

/** Dietary tags to tick: each is a pill that is on or off. */
const DietaryPicker = ({
  value,
  disabled,
  onChange,
}: {
  value: DietaryTag[];
  disabled: boolean;
  onChange: (next: DietaryTag[]) => void;
}) => {
  const { t } = useTranslation('pms');
  const names = useDietaryNames();

  return (
    <fieldset className="flex flex-wrap gap-1">
      <legend className="sr-only">{t('Dietary')}</legend>
      {DIETARY_TAGS.map((tag) => (
        <button
          key={tag}
          type="button"
          aria-pressed={value.includes(tag)}
          disabled={disabled}
          className="rounded-md border px-2 py-0.5 text-xs hover:bg-accent disabled:opacity-60 aria-pressed:border-primary aria-pressed:bg-primary/10 aria-pressed:text-primary-text"
          onClick={() =>
            onChange(value.includes(tag) ? value.filter((on) => on !== tag) : [...value, tag])
          }
        >
          {names[tag]}
        </button>
      ))}
    </fieldset>
  );
};

const minutesOf = (typed: string) => {
  const minutes = Number.parseInt(typed, 10);

  return Number.isInteger(minutes) && minutes > 0 ? Math.min(minutes, 600) : null;
};

/** What the dish is: the same at every outlet that sells it. */
export const DishSection = ({ item, save }: { item: OutletItem; save: SaveMenuItem }) => {
  const { t } = useTranslation('pms');

  return (
    <DetailSection title={t('About the dish')}>
      <TextRow
        label={t('Description')}
        icon={FIELD_ICONS.description}
        value={item.description}
        onSave={save && ((description) => save({ description }))}
      />
      <TextRow
        label={t('Minutes to make')}
        icon={IconClock}
        value={item.prepMinutes?.toString() ?? ''}
        onSave={save && ((typed) => save({ prepMinutes: minutesOf(typed) }))}
      />
      <DetailRow label={t('Dietary')} icon={IconLeaf}>
        <DietaryPicker
          value={item.dietary}
          disabled={!save}
          onChange={(dietary) => save?.({ dietary })}
        />
      </DetailRow>
    </DetailSection>
  );
};

/** A new dish's description, time to make and dietary tags. */
export const NewDishRows = ({
  dietary,
  onDietary,
}: {
  dietary: DietaryTag[];
  onDietary: (next: DietaryTag[]) => void;
}) => {
  const { t } = useTranslation('pms');

  return (
    <>
      <RowInput
        label={t('Description')}
        icon={FIELD_ICONS.description}
        name="description"
        maxLength={1000}
        placeholder={t('menu-description-example', 'Beef, noodles and vegetables')}
      />
      <RowInput
        label={t('Minutes to make')}
        icon={IconClock}
        name="prepMinutes"
        type="number"
        min={1}
        max={600}
        hint={t('prep-minutes-hint', 'The kitchen screen shows a ticket late after this')}
      />
      <PanelFormRow label={t('Dietary')} icon={IconLeaf}>
        <DietaryPicker value={dietary} disabled={false} onChange={onDietary} />
      </PanelFormRow>
    </>
  );
};

/** Puts the same dish on another outlet's menu, at its own price. */
const AddElsewhere = ({ item, sold }: { item: OutletItem; sold: Set<string> }) => {
  const { t } = useTranslation('pms');
  const [outletId, setOutletId] = useState('');
  const [price, setPrice] = useState('');

  const outlets = useQuery(
    orpc.outlet.list.queryOptions({ input: { propertyId: item.propertyId, active: true } }),
  );

  const add = useMutation(orpc.outlet.addItem.mutationOptions(useAfterChange()));
  const others = (outlets.data ?? []).filter((outlet) => !sold.has(outlet.id));

  if (!others.length) return null;

  return (
    <div className="flex flex-col gap-1 pt-2">
      <RowSelect
        key={sold.size}
        label={t('Also sell at')}
        icon={FIELD_ICONS.property}
        name="outletId"
        options={others.map((outlet) => outlet.id)}
        names={Object.fromEntries(others.map((outlet) => [outlet.id, outlet.name]))}
        onChange={setOutletId}
      />
      <RowAmount
        label={t('Price')}
        currency={item.currency}
        name="price"
        onChange={(event) => setPrice(event.target.value)}
      />
      <ErrorText error={add.error} />
      <Button
        variant="secondary"
        className="self-end"
        disabled={!outletId || add.isPending}
        onClick={() =>
          add.mutate({
            outletId,
            productId: item.productId,
            price: price ? fromAmountInput(price, item.currency) : item.price,
          })
        }
      >
        {t('Add to that menu')}
      </Button>
    </div>
  );
};

/** Every outlet that sells the dish, at its price, and one more. */
export const SoldAtSection = ({ item, editable }: { item: OutletItem; editable: boolean }) => {
  const { t } = useTranslation('pms');
  const { open } = useOpenRecord();

  const lines = useQuery(
    orpc.outlet.menu.queryOptions({
      input: { propertyId: item.propertyId, productId: item.productId, limit: 50 },
    }),
  );

  const all = lines.data?.items ?? [];

  return (
    <DetailSection title={t('Sold at')}>
      <RecordRows loading={lines.isPending} error={lines.error} empty={false}>
        {all.map((line) => (
          <li key={line.id} className="flex items-center gap-2 px-2 py-1.5 text-sm">
            <RowButton
              onClick={() => open({ contentType: RECORDS.menuItem.type, contentId: line.id })}
            >
              {line.outletName}
            </RowButton>
            <span className="ml-auto tabular-nums">
              <Money amount={line.price} currency={line.currency} />
            </span>
            {!line.active && <span className="text-xs text-muted-foreground">{t('Off sale')}</span>}
          </li>
        ))}
      </RecordRows>
      {editable && lines.data && (
        <AddElsewhere item={item} sold={new Set(all.map((line) => line.outletId))} />
      )}
    </DetailSection>
  );
};
