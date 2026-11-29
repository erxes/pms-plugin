import { IconAlertTriangle } from '@tabler/icons-react';
import { useQuery } from '@tanstack/react-query';
import { Alert, useOpenRecord } from 'erxes-ui';
import { useTranslation } from 'react-i18next';
import { RowButton } from '~/components/Cells.tsx';
import { useAccess } from '~/lib/access.tsx';
import { RECORDS } from '~/lib/records.ts';
import { orpc } from '~/orpc.ts';

const Oversold = ({ propertyId }: { propertyId: string }) => {
  const { t } = useTranslation('pms');
  const { open } = useOpenRecord();
  const oversold = useQuery(orpc.inventory.oversold.queryOptions({ input: { propertyId } }));
  const reservations = oversold.data?.reservations ?? [];

  if (reservations.length === 0) return null;

  return (
    <Alert variant="warning" className="m-3 w-auto">
      <IconAlertTriangle />
      <Alert.Title>{t('Rooms oversold')}</Alert.Title>
      <Alert.Description>
        <p>{t('An OTA sold a room that was not free. Move a guest before they arrive.')}</p>
        <ul className="flex flex-wrap gap-x-3">
          {reservations.map((reservation) => (
            <li key={reservation.id}>
              <RowButton
                onClick={() =>
                  open({ contentType: RECORDS.reservation.type, contentId: reservation.id })
                }
              >
                {reservation.number}
              </RowButton>
            </li>
          ))}
        </ul>
      </Alert.Description>
    </Alert>
  );
};

/** The reservations of nights an OTA sold past the rooms there are, for whoever can see them. */
export const OversoldNotice = ({ propertyId }: { propertyId: string }) =>
  useAccess().can('pms.reservation.view') ? <Oversold propertyId={propertyId} /> : null;
