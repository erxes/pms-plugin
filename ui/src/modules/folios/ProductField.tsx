import { useTranslation } from 'react-i18next';
import { PickerField } from '~/components/PickerField.tsx';
import { ProductList } from './components/ProductList.tsx';
import type { ProductFieldProps } from './types/productPicker.ts';

export const ProductField = ({
  label,
  icon,
  value,
  hidden,
  onChange,
  noneLabel,
}: ProductFieldProps) => {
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
          noneLabel={noneLabel}
          onPick={(pick) => {
            onChange(pick);
            close();
          }}
        />
      )}
    </PickerField>
  );
};
