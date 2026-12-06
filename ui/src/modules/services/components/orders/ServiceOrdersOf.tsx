import type { TRecordSlotProps } from 'erxes-ui';
import { useTranslation } from 'react-i18next';
import { Loaded } from '~/components/Panel.tsx';
import { useService } from '@/services/hooks/menu/useService.ts';
import { OrderRows } from './OrderRows.tsx';
import { TabBody } from '~/components/TabBody.tsx';

/** Who ordered a service: its orders at its property, newest first, by room and guest. */
export const ServiceOrdersOf = ({ contentId }: TRecordSlotProps) => {
  const { t } = useTranslation('pms');

  return (
    <Loaded query={useService(contentId)}>
      {(service) => (
        <TabBody>
          <OrderRows
            of={{ propertyId: service.propertyId, serviceId: service.id }}
            nameOf={(order) =>
              [order.roomNumber, order.guestName, `×${order.quantity}`].filter(Boolean).join(' · ')
            }
            hint={t(
              'service-orders-of-hint',
              'Guests order it in the hotel’s app, or the desk orders it from their stay.',
            )}
          />
        </TabBody>
      )}
    </Loaded>
  );
};
