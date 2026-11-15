import { useMutation } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { FormInput, FormSheet, FormTextarea, SaveForm } from '../components/Forms.tsx';
import { useAccess } from '../lib/access.tsx';
import type { Guest } from '../lib/api.ts';
import { optional, text } from '../lib/form.ts';
import { fullName, isoDay } from '../lib/format.ts';
import { useAfterChange } from '../lib/mutate.ts';
import { orpc } from '../orpc.ts';
import { GuestReservations } from './GuestReservations.tsx';

const contactOf = (form: FormData) => ({
  firstName: text(form, 'firstName'),
  lastName: text(form, 'lastName'),
  email: text(form, 'email'),
  phone: text(form, 'phone'),
  nationality: text(form, 'nationality'),
  preferences: text(form, 'preferences'),
  notes: text(form, 'notes'),
});

const personalOf = (form: FormData) => ({
  documentType: text(form, 'documentType'),
  documentNumber: text(form, 'documentNumber'),
  birthDate: optional(form, 'birthDate'),
});

const Contact = ({ guest }: { guest?: Guest }) => {
  const { t } = useTranslation('pms');

  return (
    <div className="grid grid-cols-2 gap-4">
      <FormInput
        label={t('First name')}
        name="firstName"
        required
        defaultValue={guest?.firstName}
      />
      <FormInput label={t('Last name')} name="lastName" defaultValue={guest?.lastName} />
      <FormInput label={t('Email')} name="email" type="email" defaultValue={guest?.email} />
      <FormInput label={t('Phone')} name="phone" type="tel" defaultValue={guest?.phone} />
      <FormInput label={t('Nationality')} name="nationality" defaultValue={guest?.nationality} />
    </div>
  );
};

const Personal = ({ guest }: { guest?: Guest }) => {
  const { t } = useTranslation('pms');

  return (
    <div className="grid grid-cols-2 gap-4">
      <FormInput
        label={t('Document type')}
        name="documentType"
        defaultValue={guest?.documentType}
      />
      <FormInput
        label={t('Document number')}
        name="documentNumber"
        defaultValue={guest?.documentNumber}
      />
      <FormInput
        label={t('Birth date')}
        name="birthDate"
        type="date"
        max={isoDay()}
        defaultValue={guest?.birthDate ?? ''}
      />
    </div>
  );
};

const Notes = ({ guest }: { guest?: Guest }) => {
  const { t } = useTranslation('pms');

  return (
    <>
      <FormTextarea
        label={t('Preferences')}
        name="preferences"
        rows={2}
        defaultValue={guest?.preferences}
      />
      <FormTextarea label={t('Notes')} name="notes" rows={2} defaultValue={guest?.notes} />
    </>
  );
};

export const GuestSheet = ({
  guest,
  open,
  onClose,
}: {
  guest?: Guest;
  open: boolean;
  onClose: () => void;
}) => {
  const { t } = useTranslation('pms');
  const { can } = useAccess();
  const after = useAfterChange(onClose);
  const create = useMutation(orpc.guest.create.mutationOptions(after));
  const update = useMutation(orpc.guest.update.mutationOptions(after));
  const { error, isPending } = guest ? update : create;
  const personal = can('pms.guest.personal') && !guest?.personalHidden;

  const save = (form: FormData) => {
    const fields = { ...contactOf(form), ...(personal ? personalOf(form) : {}) };

    if (guest) update.mutate({ id: guest.id, ...fields });
    else create.mutate(fields);
  };

  return (
    <FormSheet open={open} onClose={onClose} title={guest ? fullName(guest) : t('New guest')}>
      <div className="flex flex-col gap-6">
        <SaveForm save={save} error={error} pending={isPending}>
          <Contact guest={guest} />
          {personal && <Personal guest={guest} />}
          <Notes guest={guest} />
        </SaveForm>
        {guest && can('pms.reservation.view') && <GuestReservations guestId={guest.id} />}
      </div>
    </FormSheet>
  );
};
