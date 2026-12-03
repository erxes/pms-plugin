import { RowAmount } from '~/components/AmountRow.tsx';
import { useMutation } from '@tanstack/react-query';
import { IconPhoto } from '@tabler/icons-react';
import { fromAmountInput, PanelFormRow, PanelSection, useUpload } from 'erxes-ui';
import type { TRecordDraftProps } from 'erxes-ui';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { PanelForm, RowInput, RowTextarea } from '~/components/Panel.tsx';
import { FIELD_ICONS } from '~/lib/fieldIcons.ts';
import { editorContent, optional, stringOf, text } from '~/lib/form.ts';
import { useAfterSave } from '~/lib/mutate.ts';
import { useProperty } from '~/lib/property.tsx';
import { orpc } from '~/orpc.ts';
import { CategoryRow } from './CategoryRow.tsx';
import { ImagesField } from './ServiceImages.tsx';
import { ServiceKitchen } from './ServiceKitchen.tsx';
import { hoursFrom } from '@/services/utils/serviceHours.ts';
import { ServiceHoursFields } from '@/services/components/ServiceHours.tsx';

/** A new service is named and priced here; erxes gets its product, so nobody adds one there first. */
export const ServiceNew = ({ defaults, onCreated, onCancel }: TRecordDraftProps) => {
  const { t } = useTranslation('pms');
  const { property, properties } = useProperty();
  const propertyId = stringOf(defaults.propertyId) ?? property?.id;
  const [categoryId, setCategoryId] = useState<string | null>(null);
  const [kitchenOutletId, setKitchenOutletId] = useState<string | null>(null);
  const [imageIds, setImageIds] = useState<string[]>([]);
  const uploader = useUpload();
  const [only] = properties.length === 1 ? properties : [];
  const chosen = properties.find((one) => one.id === propertyId) ?? only;
  const currency = chosen?.currency ?? '';

  const create = useMutation(
    orpc.service.create.mutationOptions(useAfterSave((service) => onCreated(service.id))),
  );

  const save = (form: FormData) => {
    if (!chosen || uploader.isLoading || create.isPending) return;

    create.mutate({
      propertyId: chosen.id,
      name: text(form, 'name'),
      price: fromAmountInput(text(form, 'price'), currency),
      description: editorContent(form, 'description'),
      code: optional(form, 'code'),
      categoryId,
      kitchenOutletId,
      imageIds,
      ...hoursFrom(form),
    });
  };

  return (
    <PanelForm
      save={save}
      onCancel={onCancel}
      pending={create.isPending || uploader.isLoading}
      error={create.error}
      submit={t('Add service')}
      next={t('menu-next', 'Guests who are checked in can order it from the hotel’s app.')}
    >
      <RowInput
        label={t('Name')}
        icon={FIELD_ICONS.name}
        name="name"
        required
        maxLength={200}
        placeholder={t('service-name-example', 'Massage, sauna, laundry')}
      />
      <RowInput label={t('Code')} icon={FIELD_ICONS.code} name="code" maxLength={100} />
      <CategoryRow value={categoryId} onChange={setCategoryId} />
      <RowAmount label={t('Price')} currency={currency} name="price" required />
      {chosen && (
        <ServiceKitchen
          propertyId={chosen.id}
          outletId={kitchenOutletId}
          onChange={setKitchenOutletId}
        />
      )}
      <RowTextarea
        label={t('Description')}
        icon={FIELD_ICONS.description}
        name="description"
        rows={3}
        placeholder={t('service-description-example', 'What the service includes')}
      />
      <PanelFormRow label={t('Images')} icon={IconPhoto}>
        <ImagesField
          value={imageIds}
          onChange={setImageIds}
          onAdd={(id) => setImageIds((ids) => [...ids, id])}
          uploader={uploader}
          multiple={false}
        />
      </PanelFormRow>
      <PanelSection nested title={t('Service hours')}>
        <ServiceHoursFields />
      </PanelSection>
    </PanelForm>
  );
};
