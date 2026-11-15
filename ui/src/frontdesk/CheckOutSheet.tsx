import { ORPCError } from '@orpc/client';
import { useMutation } from '@tanstack/react-query';
import { Button } from 'erxes-ui';
import { useTranslation } from 'react-i18next';
import { z } from 'zod';
import { GuestName, Money, RowLink, Stay } from '../components/Cells.tsx';
import { FormSheet } from '../components/Forms.tsx';
import { ErrorText, Facts } from '../components/Page.tsx';
import { useAccess } from '../lib/access.tsx';
import { useAfterChange } from '../lib/mutate.ts';
import { orpc } from '../orpc.ts';
import type { Guest } from './board.ts';

const BalanceDue = z.object({
  code: z.literal('BALANCE_DUE'),
  balance: z.number(),
  folioId: z.string(),
});

const balanceDueOf = (error: unknown) =>
  error instanceof ORPCError ? (BalanceDue.safeParse(error.data).data ?? null) : null;

const CheckOutForm = ({ guest, onClose }: { guest: Guest; onClose: () => void }) => {
  const { t } = useTranslation('pms');
  const { can } = useAccess();
  const { onSuccess } = useAfterChange(onClose);
  const checkOut = useMutation(orpc.stay.checkOut.mutationOptions({ onSuccess }));
  const due = balanceDueOf(checkOut.error);

  return (
    <div className="flex flex-col gap-4">
      <Facts
        rows={[
          [t('Guest'), <GuestName key="guest" name={guest.guestName} />],
          [t('Reservation'), guest.number],
          [t('Room'), guest.roomNumber ?? ''],
          [t('Dates'), <Stay key="dates" checkIn={guest.checkIn} checkOut={guest.checkOut} />],
        ]}
      />
      <ErrorText error={checkOut.error} />
      {due && (
        <div className="flex flex-col gap-2 rounded-lg border p-4 text-sm">
          <span>
            {t('Balance due')}: <Money amount={due.balance} currency={guest.currency} />
          </span>
          <RowLink to={`/pms/folios/${due.folioId}`}>{t('Open the folio')}</RowLink>
        </div>
      )}
      <div className="flex gap-2">
        <Button disabled={checkOut.isPending} onClick={() => checkOut.mutate({ id: guest.stayId })}>
          {t('Check out')}
        </Button>
        {due && can('pms.folio.close') && (
          <Button
            variant="outline"
            disabled={checkOut.isPending}
            onClick={() => checkOut.mutate({ id: guest.stayId, leaveBalance: true })}
          >
            {t('Check out with balance')}
          </Button>
        )}
      </div>
    </div>
  );
};

export const CheckOutSheet = ({ guest, onClose }: { guest: Guest | null; onClose: () => void }) => {
  const { t } = useTranslation('pms');

  return (
    <FormSheet open={guest !== null} onClose={onClose} title={t('Check out')}>
      {guest && <CheckOutForm guest={guest} onClose={onClose} />}
    </FormSheet>
  );
};
