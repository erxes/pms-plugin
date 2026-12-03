import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { PickerField } from '~/components/PickerField.tsx';
import { FIELD_ICONS } from '~/lib/fieldIcons.ts';
import { stayName } from '@/services/utils/serviceOrder.ts';
import type { OrderDraft, InHouse } from '@/services/types/orders.ts';
import { OrderForm } from './OrderForm.tsx';
import { StayList } from './StayList.tsx';

/** From the Service orders page nobody is chosen yet, so the form starts with who is in the house. */
export const OrderForInHouseGuest = ({
  propertyId,
  ...draft
}: OrderDraft & { propertyId?: string }) => {
  const { t } = useTranslation('pms');
  const [stay, setStay] = useState<InHouse>();

  return (
    <OrderForm
      stay={stay}
      picker={
        <PickerField
          label={t('Guest')}
          icon={FIELD_ICONS.customer}
          shown={stay ? stayName(stay) : ''}
          placeholder={t('Pick a guest in the house')}
        >
          {(close) => (
            <StayList
              propertyId={propertyId}
              value={stay}
              onPick={(picked) => {
                setStay(picked);
                close();
              }}
            />
          )}
        </PickerField>
      }
      {...draft}
    />
  );
};
