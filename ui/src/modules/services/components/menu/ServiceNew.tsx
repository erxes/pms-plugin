import { RowAmount } from '~/components/AmountRow.tsx';
import { IconPhoto } from '@tabler/icons-react';
import { PanelFormRow, PanelSection, toAmountInput } from 'erxes-ui';
import type { TRecordDraftProps } from 'erxes-ui';
import { useTranslation } from 'react-i18next';
import { PanelForm, RowInput, RowTextarea } from '~/components/Panel.tsx';
import { FIELD_ICONS } from '~/lib/fieldIcons.ts';
import { CategoryRow } from './CategoryRow.tsx';
import { ImagesField } from './ServiceImages.tsx';
import { ServiceKitchen } from './ServiceKitchen.tsx';
import { ServiceHoursFields } from '@/services/components/ServiceHours.tsx';
import { ProductField } from '@/folios/ProductField.tsx';
import { useServiceDraft } from '@/services/hooks/menu/useServiceDraft.ts';

/** Add an existing product or name a new service, then set its property price and hours. */
export const ServiceNew = (props: TRecordDraftProps) => {
  const { t } = useTranslation('pms');
  const draft = useServiceDraft(props);
  const { chosen, currency, product } = draft;

  return (
    <PanelForm
      save={draft.save}
      onCancel={props.onCancel}
      pending={draft.create.isPending || draft.uploader.isLoading}
      error={draft.create.error}
      submit={t('Add service')}
      next={t('menu-next', 'Guests who are checked in can order it from the hotel’s app.')}
    >
      <ProductField
        label={t('Use existing product')}
        icon={FIELD_ICONS.type}
        value={product}
        hidden={[]}
        noneLabel={t('Create a new service')}
        onChange={draft.setProduct}
      />
      {!product && (
        <>
          <RowInput
            label={t('Name')}
            icon={FIELD_ICONS.name}
            name="name"
            required
            maxLength={200}
          />
          <RowInput label={t('Code')} icon={FIELD_ICONS.code} name="code" maxLength={100} />
          <CategoryRow value={draft.categoryId} onChange={draft.setCategoryId} />
        </>
      )}
      <RowAmount
        key={product?.id ?? 'new'}
        label={t('Price')}
        currency={currency}
        name="price"
        defaultValue={
          product && (!product.currency || product.currency === currency)
            ? toAmountInput(product.price, currency)
            : undefined
        }
        required
      />
      {chosen && (
        <ServiceKitchen
          propertyId={chosen.id}
          outletId={draft.kitchenOutletId}
          onChange={draft.setKitchenOutletId}
        />
      )}
      <RowTextarea
        label={t('Description')}
        icon={FIELD_ICONS.description}
        name="description"
        rows={3}
        placeholder={t('service-description-example', 'What the service includes')}
      />
      {!product && (
        <PanelFormRow label={t('Images')} icon={IconPhoto}>
          <ImagesField
            value={draft.imageIds}
            onChange={draft.setImageIds}
            onAdd={(id) => draft.setImageIds((ids) => [...ids, id])}
            uploader={draft.uploader}
            multiple={false}
          />
        </PanelFormRow>
      )}
      <PanelSection nested title={t('Service hours')}>
        <ServiceHoursFields />
      </PanelSection>
    </PanelForm>
  );
};
