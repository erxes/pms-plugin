import { IconToolsKitchen2 } from '@tabler/icons-react';
import { cn } from 'erxes-ui';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Money } from '~/components/Cells.tsx';
import { imageUrl } from '@/services/utils/serviceImages.ts';
import { isSoldOut, type LeftOf, useCategories } from '@/restaurant/hooks/useRestaurant.ts';
import type { OutletItem } from '@/restaurant/types.ts';

const ALL = 'all';

const Minutes = ({ count }: { count: number }) => {
  const { t } = useTranslation('pms');

  return t('{{count}} min', { count });
};

const OTHER = 'other';

/** The menu's categories in erxes' order, with "Other" for lines that have none. */
export const useSections = (items: OutletItem[]) => {
  const { t } = useTranslation('pms');
  const categories = useCategories().data?.data ?? [];
  const used = new Set(items.map((item) => item.categoryId ?? OTHER));

  const named = categories
    .filter((category) => used.has(category.id))
    .map((category) => ({ id: category.id, name: category.name }));

  const known = new Set(named.map((category) => category.id));

  // A category erxes no longer lists, or one this member may not read, goes under Other.
  const sectionOf = (item: OutletItem) =>
    item.categoryId && known.has(item.categoryId) ? item.categoryId : OTHER;

  const other = items.some((item) => sectionOf(item) === OTHER);

  return {
    sections: [...named, ...(other && named.length ? [{ id: OTHER, name: t('Other') }] : [])],
    sectionOf,
  };
};

/** From here down the tile warns that the goods run out. */
const FEW = 5;

const StockLeft = ({ left }: { left: number }) => {
  const { t } = useTranslation('pms');

  if (isSoldOut(left)) {
    return <span className="font-medium text-destructive-text">{t('Out of stock')}</span>;
  }

  return (
    <span
      className={cn('tabular-nums', left <= FEW ? 'text-warning-text' : 'text-muted-foreground')}
    >
      {t('{{number}} left', { number: Math.floor(left) })}
    </span>
  );
};

/**
 * A dish or drink to tap: its picture, name and price. It stays small so a busy menu fits on one
 * screen, and the price is bold because it is what the waiter reads back.
 */
export const MenuTile = ({
  item,
  disabled = false,
  onPick,
  ordered = 0,
  left,
}: {
  item: OutletItem;
  disabled?: boolean;
  onPick: () => void;
  ordered?: number;
  /** What the outlet can still sell, for goods: sold out can't be picked. */
  left?: number;
}) => {
  const { t } = useTranslation('pms');

  return (
    <button
      type="button"
      className={cn(
        'relative flex flex-col overflow-hidden rounded-lg border bg-background text-left text-sm transition-colors hover:border-primary/40 hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none active:bg-accent disabled:opacity-50',
        ordered > 0 && 'border-primary',
      )}
      disabled={disabled || isSoldOut(left)}
      onClick={onPick}
    >
      {ordered > 0 && (
        <span className="absolute top-1.5 right-1.5 rounded-full bg-primary px-2 py-0.5 text-xs font-semibold text-primary-foreground tabular-nums">
          <span aria-hidden>{ordered}</span>
          <span className="sr-only">
            {t('pos-menu-ordered', '{{count}} on the check', { count: ordered })}
          </span>
        </span>
      )}
      <span className="flex aspect-2/1 w-full items-center justify-center overflow-hidden bg-muted">
        {item.imageId ? (
          <img
            src={imageUrl(item.imageId)}
            alt=""
            loading="lazy"
            className="size-full object-cover"
          />
        ) : (
          <IconToolsKitchen2 className="size-5 text-muted-foreground" aria-hidden />
        )}
      </span>
      <span className="flex flex-1 flex-col gap-1 px-2 py-1.5">
        <span className="line-clamp-2 leading-tight font-medium wrap-anywhere">{item.name}</span>
        <span className="mt-auto flex flex-wrap items-baseline justify-between gap-x-2 text-xs">
          <span className="text-sm font-bold tabular-nums">
            <Money amount={item.price} currency={item.currency} />
          </span>
          {item.prepMinutes ? (
            <span className="whitespace-nowrap text-muted-foreground">
              <Minutes count={item.prepMinutes} />
            </span>
          ) : null}
          {left !== undefined && <StockLeft left={left} />}
        </span>
      </span>
    </button>
  );
};

/** The menu by category, a tile per dish or drink with its picture: a tap picks it. */
export const MenuGrid = ({
  items,
  leftOf,
  disabled,
  onPick,
}: {
  items: OutletItem[];
  leftOf: LeftOf;
  disabled: boolean;
  onPick: (item: OutletItem) => void;
}) => {
  const { t } = useTranslation('pms');
  const { sections, sectionOf } = useSections(items);
  const [chosen, setChosen] = useState(ALL);
  const section = sections.some((one) => one.id === chosen) ? chosen : ALL;
  const shown = section === ALL ? items : items.filter((item) => sectionOf(item) === section);

  return (
    <div className="flex flex-col gap-2">
      {sections.length > 0 && (
        <fieldset className="flex flex-wrap gap-1">
          <legend className="sr-only">{t('Category')}</legend>
          {[{ id: ALL, name: t('All') }, ...sections].map((one) => (
            <button
              key={one.id}
              type="button"
              aria-pressed={one.id === section}
              className="rounded-full border px-3 py-1 text-sm hover:bg-accent aria-pressed:border-primary aria-pressed:bg-primary aria-pressed:text-primary-foreground"
              onClick={() => setChosen(one.id)}
            >
              {one.name}
            </button>
          ))}
        </fieldset>
      )}
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 2xl:grid-cols-4">
        {shown.map((item) => (
          <MenuTile
            key={item.id}
            item={item}
            left={leftOf(item.id)}
            disabled={disabled}
            onPick={() => onPick(item)}
          />
        ))}
      </div>
    </div>
  );
};
