import { IconBed } from '@tabler/icons-react';
import { useMutation } from '@tanstack/react-query';
import { Button } from 'erxes-ui';
import { useTranslation } from 'react-i18next';
import { Money } from '~/components/Cells.tsx';
import { useAfterChange } from '~/lib/mutate.ts';
import { orpc } from '~/orpc.ts';
import { useRefreshChangedPrice } from '@/restaurant/hooks/useRestaurant.ts';
import type { CheckRecord } from '@/restaurant/types.ts';

/** Closes a room service check on the folio of the guest it went to. */
export const RoomCharge = ({
  check,
  disabled,
  onDone,
}: {
  check: CheckRecord;
  disabled: boolean;
  onDone: () => void;
}) => {
  const { t } = useTranslation('pms');

  const charge = useMutation(
    orpc.check.chargeToRoom.mutationOptions({
      ...useAfterChange(onDone),
      ...useRefreshChangedPrice(),
    }),
  );

  const reservationId = check.roomReservationId;

  if (!reservationId) return null;

  return (
    <Button
      size="lg"
      className="h-12 w-full justify-between"
      disabled={disabled || charge.isPending || !check.lines.length}
      onClick={() => charge.mutate({ id: check.id, reservationId, expectedDue: check.due })}
    >
      <span className="flex items-center gap-2">
        <IconBed />
        {t('pos-charge-room', 'Charge to room {{number}}', { number: check.roomNumber ?? '' })}
      </span>
      <Money amount={check.due} currency={check.currency} />
    </Button>
  );
};
