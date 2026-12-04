import { EntityPicker } from 'erxes-ui';
import { useTranslation } from 'react-i18next';
import { Money } from '~/components/Cells.tsx';
import { useProductSearch } from '@/folios/hooks/useProductSearch.ts';
import type { ProductListProps } from '@/folios/types/productPicker.ts';

export const ProductList = ({ value, hidden, onPick, noneLabel }: ProductListProps) => {
  const { t } = useTranslation('pms');
  const { products, items, setSearch } = useProductSearch(hidden);

  return (
    <EntityPicker
      items={items}
      itemKey={(product) => ({ id: product.id, label: product.name })}
      renderItem={(product) => (
        <span className="flex w-full justify-between gap-4">
          <span>{product.name}</span>
          {product.currency && (
            <span className="text-xs text-muted-foreground">
              <Money amount={product.price} currency={product.currency} />
            </span>
          )}
        </span>
      )}
      value={value ? [value.id] : []}
      onValueChange={([id]) => onPick(items.find((product) => product.id === id) ?? null)}
      onSearchChange={setSearch}
      searchPlaceholder={t('Search products')}
      noneLabel={noneLabel}
      loading={products.isPending}
      error={products.error}
    />
  );
};
