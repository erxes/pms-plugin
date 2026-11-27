import { orpc as core } from '@erxes/core-contract/client';
import { useQueries } from '@tanstack/react-query';
import { Button } from 'erxes-ui';
import { IconX } from '@tabler/icons-react';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { FIELD_ICONS } from '~/lib/fieldIcons.ts';
import { ProductField } from '@/folios/ProductField.tsx';
import { CategoryRow } from '@/services/components/menu/CategoryRow.tsx';
import type { PricingSettings } from './fields.ts';

const useProductNames = (ids: string[]) => {
  const size = 50;

  const queries = useQueries({
    queries: Array.from({ length: Math.ceil(ids.length / size) }, (_, page) =>
      core.products.lookup.queryOptions({
        input: { ids: ids.slice(page * size, (page + 1) * size).join(',') },
      }),
    ),
  });

  return new Map(
    queries.flatMap(({ data }) => (data?.data ?? []).map((p) => [p.id, p.name] as const)),
  );
};

const SelectedProduct = ({ name, remove }: { name: string; remove: () => void }) => {
  const { t } = useTranslation('pms');

  return (
    <Button
      type="button"
      variant="secondary"
      size="sm"
      onClick={remove}
      aria-label={t('pricing-remove-product', 'Remove {{name}}', { name })}
    >
      {name}
      <IconX />
    </Button>
  );
};

const Products = ({ label, name, initial }: { label: string; name: string; initial: string[] }) => {
  const [ids, setIds] = useState(initial);
  const names = useProductNames(ids);

  return (
    <>
      <ProductField
        label={label}
        icon={FIELD_ICONS.type}
        value={null}
        hidden={ids}
        onChange={(product) => {
          if (product) setIds([...ids, product.id]);
        }}
      />
      {ids.length > 0 && (
        <div className="flex flex-wrap gap-1">
          {ids.map((id) => (
            <span key={id}>
              <input type="hidden" name={name} value={id} />
              <SelectedProduct
                name={names.get(id) ?? id}
                remove={() => setIds(ids.filter((other) => other !== id))}
              />
            </span>
          ))}
        </div>
      )}
    </>
  );
};

export const RuleProducts = ({
  settings,
  restaurant,
}: {
  settings?: PricingSettings;
  restaurant: boolean;
}) => {
  const { t } = useTranslation('pms');
  const [category, setCategory] = useState(settings?.categoryId ?? null);

  return (
    <>
      {restaurant && (
        <>
          <CategoryRow value={category} onChange={setCategory} />
          <input type="hidden" name="categoryId" value={category ?? ''} />
        </>
      )}
      <Products
        name="productIds"
        label={t('Eligible products')}
        initial={settings?.productIds ?? []}
      />
      <Products
        name="excludedProductIds"
        label={t('Excluded products')}
        initial={settings?.excludedProductIds ?? []}
      />
      <p className="text-xs text-muted-foreground">
        {t(
          'pricing-product-hint',
          'Leave eligible products empty to include all products in the selected scope.',
        )}
      </p>
    </>
  );
};
