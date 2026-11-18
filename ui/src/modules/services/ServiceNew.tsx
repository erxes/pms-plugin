import { useMutation } from '@tanstack/react-query';
import { fromAmountInput, type TRecordDraftProps } from 'erxes-ui';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { PanelForm, RowInput, RowTextarea } from '~/components/Panel.tsx';
import { FIELD_ICONS } from '~/lib/fieldIcons.ts';
import { text } from '~/lib/form.ts';
import { useAfterChange } from '~/lib/mutate.ts';
import { useProperty } from '~/lib/property.tsx';
import { orpc } from '~/orpc.ts';
import { PropertyRow } from '@/rooms/Pickers.tsx';

/** A new service is named and priced here; erxes gets its product, so nobody adds one there first. */
export const ServiceNew = ({ defaults, onCreated, onCancel }: TRecordDraftProps) => {
  const { t } = useTranslation('pms');
  const { property, properties } = useProperty();
  const given = typeof defaults.propertyId === 'string' ? defaults.propertyId : property?.id;
  const [propertyId, setPropertyId] = useState(given);
  const [only] = properties.length === 1 ? properties : [];
  const chosen = properties.find((one) => one.id === propertyId) ?? only;
  const currency = chosen?.currency ?? '';

  const create = useMutation(
    orpc.service.create.mutationOptions(useAfterChange((service) => onCreated(service.id))),
  );

  const save = (form: FormData) => {
    if (!chosen) return;

    create.mutate({
      propertyId: chosen.id,
      name: text(form, 'name'),
      price: fromAmountInput(text(form, 'price'), currency),
      description: text(form, 'description'),
    });
  };

  return (
    <PanelForm
      save={save}
      onCancel={onCancel}
      pending={create.isPending}
      error={create.error}
      submit={t('Add service')}
      next={t('menu-next', 'Guests who are checked in can order it from the hotel’s app.')}
    >
      <PropertyRow value={propertyId} onChange={setPropertyId} />
      <RowInput
        label={t('Name')}
        icon={FIELD_ICONS.name}
        name="name"
        required
        maxLength={200}
        placeholder={t('service-name-example', 'Massage, sauna, laundry')}
      />
      <RowInput
        label={t('Price')}
        unit={currency}
        icon={FIELD_ICONS.amount}
        name="price"
        type="number"
        min={0}
        step="0.01"
        required
        placeholder="0.00"
      />
      <RowTextarea
        label={t('Description')}
        icon={FIELD_ICONS.description}
        name="description"
        rows={3}
        placeholder={t('service-description-example', 'What the guest gets and how long it takes')}
      />
    </PanelForm>
  );
};
