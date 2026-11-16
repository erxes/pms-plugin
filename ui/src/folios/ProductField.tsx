import { orpc as core } from '@erxes/core-contract/client';
import { useQuery } from '@tanstack/react-query';
import type { Icon } from '@tabler/icons-react';
import { EntityPicker } from 'erxes-ui';
import { useDeferredValue, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Money } from '../components/Cells.tsx';
import { PickerField } from '../components/PickerField.tsx';

export interface ProductPick {
  id: string;
  name: string;
  price: number;
  currency: string | null;
}

const ProductList = ({
  value,
  hidden,
  onPick,
}: {
  value: ProductPick | null;
  hidden: string[];
  onPick: (pick: ProductPick | null) => void;
}) => {
  const { t } = useTranslation('pms');
  const [search, setSearch] = useState('');
  const term = useDeferredValue(search.trim());
  const input = { search: term || undefined, all: true, limit: 20 };
  const products = useQuery(core.products.list.queryOptions({ input }));
  const items = (products.data?.data ?? []).filter((product) => !hidden.includes(product.id));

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
      loading={products.isPending}
      error={products.error}
    />
  );
};

export const ProductField = ({
  label,
  icon,
  value,
  hidden,
  onChange,
}: {
  label: string;
  icon: Icon;
  value: ProductPick | null;
  hidden: string[];
  onChange: (pick: ProductPick | null) => void;
}) => {
  const { t } = useTranslation('pms');

  return (
    <PickerField
      label={label}
      icon={icon}
      shown={value?.name ?? ''}
      placeholder={t('Pick a product')}
    >
      {(close) => (
        <ProductList
          value={value}
          hidden={hidden}
          onPick={(pick) => {
            onChange(pick);
            close();
          }}
        />
      )}
    </PickerField>
  );
};
