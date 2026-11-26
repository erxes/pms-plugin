import type { Product } from '@erxes/core-contract';
import { useTranslation } from 'react-i18next';
import { TextRow } from '~/components/TextRow.tsx';
import { FIELD_ICONS } from '~/lib/fieldIcons.ts';
import type { SaveProduct } from '@/services/types/menu.ts';
import { CategoryRow } from './CategoryRow.tsx';

/** The product's code and category among a menu line's rows. */
export const ProductRows = ({ product, save }: { product: Product; save: SaveProduct }) => {
  const { t } = useTranslation('pms');

  return (
    <>
      <TextRow
        label={t('Code')}
        icon={FIELD_ICONS.code}
        value={product.code ?? ''}
        onSave={save && ((code) => save({ code: code || null }))}
      />
      <CategoryRow
        value={product.categoryId}
        onChange={save && ((categoryId) => save({ categoryId }))}
      />
    </>
  );
};
