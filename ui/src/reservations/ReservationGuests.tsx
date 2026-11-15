import { IconPlus } from '@tabler/icons-react';
import { useMutation } from '@tanstack/react-query';
import { Badge, Button } from 'erxes-ui';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { type Column, DataList } from '../components/DataList.tsx';
import { FormInput, FormSheet, SaveForm } from '../components/Forms.tsx';
import { Section } from '../components/Page.tsx';
import { GuestField, type GuestPick, NewGuestName } from '../guests/GuestField.tsx';
import { useAccess } from '../lib/access.tsx';
import type { ReservationDetail } from '../lib/api.ts';
import { text } from '../lib/form.ts';
import { fullName } from '../lib/format.ts';
import { useAfterChange } from '../lib/mutate.ts';
import { orpc } from '../orpc.ts';

type Linked = ReservationDetail['guests'][number] & { reservationId: string; manage: boolean };

const GuestActions = ({ guest }: { guest: Linked }) => {
  const { t } = useTranslation('pms');
  const after = useAfterChange();
  const primary = useMutation(orpc.reservation.setPrimaryGuest.mutationOptions(after));
  const remove = useMutation(orpc.reservation.removeGuest.mutationOptions(after));
  const ids = { reservationId: guest.reservationId, guestId: guest.id };

  if (!guest.manage) return null;

  return (
    <div className="flex justify-end gap-2">
      {!guest.isPrimary && (
        <Button
          variant="outline"
          size="sm"
          disabled={primary.isPending}
          onClick={() => primary.mutate(ids)}
        >
          {t('Make primary')}
        </Button>
      )}
      <Button
        variant="ghost"
        size="sm"
        disabled={remove.isPending}
        onClick={() => remove.mutate(ids)}
      >
        {t('Remove')}
      </Button>
    </div>
  );
};

const PrimaryBadge = ({ primary }: { primary: boolean }) => {
  const { t } = useTranslation('pms');

  return primary ? <Badge variant="info">{t('Primary')}</Badge> : null;
};

const COLUMNS: Column<Linked>[] = [
  { header: 'Name', cell: (row) => fullName(row) },
  { header: 'Email', cell: (row) => row.email },
  { header: 'Phone', cell: (row) => row.phone },
  { header: 'Nationality', cell: (row) => row.nationality },
  { header: 'Primary', cell: (row) => <PrimaryBadge primary={row.isPrimary} /> },
  { header: 'Actions', cell: (row) => <GuestActions guest={row} /> },
];

const AddGuestSheet = ({
  reservationId,
  open,
  onClose,
}: {
  reservationId: string;
  open: boolean;
  onClose: () => void;
}) => {
  const { t } = useTranslation('pms');
  const [guest, setGuest] = useState<GuestPick>(null);

  const close = () => {
    setGuest(null);
    onClose();
  };

  const add = useMutation(orpc.reservation.addGuest.mutationOptions(useAfterChange(close)));

  const save = (form: FormData) => {
    if (!guest) return;

    add.mutate({
      reservationId,
      guest:
        guest.kind === 'existing'
          ? { guestId: guest.id }
          : {
              firstName: text(form, 'firstName'),
              lastName: text(form, 'lastName'),
              email: text(form, 'email'),
              phone: text(form, 'phone'),
              nationality: text(form, 'nationality'),
            },
    });
  };

  return (
    <FormSheet open={open} onClose={close} title={t('Add guest')}>
      <div className="flex flex-col gap-4">
        <GuestField label={t('Guest')} value={guest} onChange={setGuest} />
        {guest && (
          <SaveForm save={save} error={add.error} pending={add.isPending} submit={t('Add guest')}>
            {guest.kind === 'new' && (
              <div className="grid grid-cols-2 gap-4">
                <NewGuestName name={guest.name} />
                <FormInput label={t('Email')} name="email" type="email" />
                <FormInput label={t('Phone')} name="phone" type="tel" />
                <FormInput label={t('Nationality')} name="nationality" />
              </div>
            )}
          </SaveForm>
        )}
      </div>
    </FormSheet>
  );
};

export const ReservationGuests = ({ reservation }: { reservation: ReservationDetail }) => {
  const { t } = useTranslation('pms');
  const { can } = useAccess();
  const [adding, setAdding] = useState(false);
  const manage = can('pms.reservation.manage');

  const rows = reservation.guests.map((guest) => ({
    ...guest,
    reservationId: reservation.id,
    manage,
  }));

  return (
    <Section
      title={t('Guests')}
      actions={
        manage && (
          <Button variant="outline" size="sm" onClick={() => setAdding(true)}>
            <IconPlus />
            {t('Add guest')}
          </Button>
        )
      }
    >
      <DataList
        rows={rows}
        rowKey={(row) => row.id}
        columns={COLUMNS}
        empty={t('No guests on this reservation')}
      />
      <AddGuestSheet
        reservationId={reservation.id}
        open={adding}
        onClose={() => setAdding(false)}
      />
    </Section>
  );
};
