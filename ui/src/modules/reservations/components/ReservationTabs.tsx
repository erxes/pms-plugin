import { BalanceRow } from '@/folios/components/BalanceRow.tsx';
import { IconPlus } from '@tabler/icons-react';
import { useMutation } from '@tanstack/react-query';
import { Badge, Button, cn, type TRecordSlotProps, useConfirm } from 'erxes-ui';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Money } from '~/components/Cells.tsx';
import { DetailRow, DetailSection, Loaded, PanelForm, RowInput } from '~/components/Panel.tsx';
import { Blank } from '~/components/Blank.tsx';
import { RecordRow } from '~/components/RecordRows.tsx';
import { StatusBadge } from '~/components/StatusBadge.tsx';
import { GuestField } from '@/guests/GuestField.tsx';
import { type GuestPick } from '@/guests/types/picker.ts';
import { NewGuestFields } from '@/guests/components/NewGuestFields.tsx';
import { newGuestOf } from '@/guests/utils/newGuestOf.ts';
import type { ReservationDetail } from '~/lib/api.ts';
import { useConfirmLabels } from '~/lib/confirm.ts';
import { FIELD_ICONS } from '~/lib/fieldIcons.ts';
import { text } from '~/lib/form.ts';
import { useAfterChange, useAfterSave } from '~/lib/mutate.ts';
import { RECORDS } from '~/lib/records.ts';
import { orpc } from '~/orpc.ts';
import { CustomerName } from '@/guests/components/CustomerName.tsx';
import { StayFolios } from '@/folios/components/StayFolios.tsx';
import { useAllowed, useReservation } from '@/reservations/hooks/useReservation.ts';
import { TabBody, tabRowSize } from '~/components/TabBody.tsx';

type Linked = ReservationDetail['guests'][number];

const GuestLine = ({
  reservationId,
  guest,
  manage,
}: {
  reservationId: string;
  guest: Linked;
  manage: boolean;
}) => {
  const { t } = useTranslation('pms');
  const after = useAfterChange();
  const primary = useMutation(orpc.reservation.setPrimaryGuest.mutationOptions(after));
  const remove = useMutation(orpc.reservation.removeGuest.mutationOptions(after));
  const { confirm } = useConfirm();
  const options = useConfirmLabels();

  const removing = () =>
    void confirm({
      message: t('remove-guest', 'Remove {{name}} from this reservation?', { name: guest.name }),
      options,
    }).then(() => remove.mutate(ids));

  const ids = { reservationId, customerId: guest.customerId };

  return (
    <li className={cn('flex min-h-8 items-center gap-2 rounded-md', tabRowSize)}>
      <span className="min-w-0 flex-1 overflow-hidden">
        <CustomerName id={guest.customerId} name={guest.name} />
      </span>
      {guest.isPrimary && <Badge variant="info">{t('Primary')}</Badge>}
      {manage && !guest.isPrimary && (
        <Button
          variant="ghost"
          size="xs"
          disabled={primary.isPending}
          onClick={() => primary.mutate(ids)}
        >
          {t('Make primary')}
        </Button>
      )}
      {manage && (
        <Button variant="ghost" size="xs" disabled={remove.isPending} onClick={removing}>
          {t('Remove')}
        </Button>
      )}
    </li>
  );
};

const AddGuestForm = ({ reservationId, done }: { reservationId: string; done: () => void }) => {
  const { t } = useTranslation('pms');
  const [guest, setGuest] = useState<GuestPick>(null);
  const add = useMutation(orpc.reservation.addGuest.mutationOptions(useAfterSave(done)));

  const [missing, setMissing] = useState(false);

  const save = (form: FormData) => {
    setMissing(!guest);

    if (!guest) return;

    add.mutate({
      reservationId,
      guest:
        guest.kind === 'existing'
          ? { customerId: guest.id }
          : { ...newGuestOf(form), nationality: text(form, 'nationality') },
    });
  };

  return (
    <PanelForm
      save={save}
      onCancel={done}
      pending={add.isPending}
      error={add.error ?? (missing && !guest ? { message: t('Choose a guest') } : null)}
      submit={t('Add guest')}
    >
      <GuestField label={t('Guest')} value={guest} onChange={setGuest} />
      {guest?.kind === 'new' && (
        <>
          <NewGuestFields name={guest.name} />
          <RowInput label={t('Nationality')} icon={FIELD_ICONS.country} name="nationality" />
        </>
      )}
    </PanelForm>
  );
};

const Guests = ({ reservation }: { reservation: ReservationDetail }) => {
  const { t } = useTranslation('pms');
  const { guests: manage } = useAllowed(reservation);
  const [adding, setAdding] = useState(false);

  if (adding) {
    return (
      <TabBody>
        <DetailSection title={t('Add guest')} icon={IconPlus}>
          <AddGuestForm reservationId={reservation.id} done={() => setAdding(false)} />
        </DetailSection>
      </TabBody>
    );
  }

  return (
    <TabBody>
      {reservation.guests.length ? (
        <ul className="flex flex-col">
          {reservation.guests.map((guest) => (
            <GuestLine
              key={guest.customerId}
              reservationId={reservation.id}
              guest={guest}
              manage={manage}
            />
          ))}
        </ul>
      ) : (
        <Blank
          icon={FIELD_ICONS.guests}
          title={t('No guests on this reservation')}
          hint={
            manage &&
            t(
              'reservation-no-guests-hint',
              'Add everyone who stays, so check-in has their details.',
            )
          }
        />
      )}
      {manage && (
        <Button variant="ghost" size="sm" className="self-start" onClick={() => setAdding(true)}>
          <IconPlus />
          {t('Add guest')}
        </Button>
      )}
    </TabBody>
  );
};

export const ReservationGuests = ({ contentId }: TRecordSlotProps) => (
  <Loaded query={useReservation(contentId)}>
    {(reservation) => <Guests reservation={reservation} />}
  </Loaded>
);

const Folio = ({ reservation }: { reservation: ReservationDetail }) => {
  const { t } = useTranslation('pms');
  const { folio: canOpen } = useAllowed(reservation);
  const { folio } = reservation;

  const money = (amount: number) => <Money amount={amount} currency={folio.currency} />;

  return (
    <TabBody>
      {canOpen && (
        <ul className="flex flex-col">
          <RecordRow
            contentType={RECORDS.folio.type}
            contentId={folio.id}
            name={t('Folio {{number}}', { number: folio.number })}
            amount={money(folio.totals.balance)}
            status={<StatusBadge status={folio.status} />}
          />
        </ul>
      )}
      {canOpen && <StayFolios folios={reservation.folios} current={folio.id} />}
      <DetailSection title={t('Totals')}>
        <DetailRow label={t('Status')} icon={FIELD_ICONS.status}>
          <StatusBadge status={folio.status} />
        </DetailRow>
        <DetailRow label={t('Charges')} icon={FIELD_ICONS.amount}>
          {money(folio.totals.charges)}
        </DetailRow>
        <DetailRow label={t('Paid')} icon={FIELD_ICONS.amount}>
          {money(folio.totals.paid)}
        </DetailRow>
        <DetailRow label={t('Refunded')} icon={FIELD_ICONS.amount}>
          {money(folio.totals.refunded)}
        </DetailRow>
        <BalanceRow balance={folio.totals.balance} currency={folio.currency} />
      </DetailSection>
    </TabBody>
  );
};

export const ReservationFolio = ({ contentId }: TRecordSlotProps) => (
  <Loaded query={useReservation(contentId)}>
    {(reservation) => <Folio reservation={reservation} />}
  </Loaded>
);
