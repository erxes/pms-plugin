import { Button } from 'erxes-ui';
import { IconX } from '@tabler/icons-react';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { FIELD_ICONS } from '~/lib/fieldIcons.ts';
import { ProductField } from '@/folios/ProductField.tsx';
import { useProductsByIds } from '@/folios/hooks/useProductsByIds.ts';
import { CategoryRow } from '@/services/components/menu/CategoryRow.tsx';
import type { PricingSettings } from './fields.ts';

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
  const products = useProductsByIds(ids);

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
                name={products.get(id)?.name ?? id}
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
      <Products name="productIds" label={t('Include')} initial={settings?.productIds ?? []} />
      <Products
        name="excludedProductIds"
        label={t('Exclude')}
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
