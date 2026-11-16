import { IconPlus } from '@tabler/icons-react';
import { useQuery } from '@tanstack/react-query';
import { Command, EntityPicker } from 'erxes-ui';
import { useDeferredValue, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { FormInput } from '../components/Forms.tsx';
import { PickerField } from '../components/PickerField.tsx';
import type { Guest } from '../lib/api.ts';
import { text } from '../lib/form.ts';
import { orpc } from '../orpc.ts';

export type GuestPick =
  | { kind: 'existing'; id: string; name: string }
  | { kind: 'new'; name: string }
  | null;

const GuestItem = ({ guest }: { guest: Guest }) => (
  <span className="flex flex-col">
    <span>{guest.name}</span>
    <span className="text-xs text-muted-foreground">
      {[guest.email, guest.phone].filter(Boolean).join(' · ')}
    </span>
  </span>
);

const GuestList = ({
  value,
  noneLabel,
  onPick,
}: {
  value: GuestPick;
  noneLabel?: string;
  onPick: (pick: GuestPick) => void;
}) => {
  const { t } = useTranslation('pms');
  const [search, setSearch] = useState('');
  const term = useDeferredValue(search.trim());
  const input = { search: term || undefined, limit: 20 };
  const guests = useQuery(orpc.guest.list.queryOptions({ input }));
  const items = guests.data?.items ?? [];

  const pickId = (id: string | undefined) => {
    const guest = items.find((candidate) => candidate.customerId === id);

    onPick(guest ? { kind: 'existing', id: guest.customerId, name: guest.name } : null);
  };

  return (
    <EntityPicker
      items={items}
      itemKey={(guest) => ({ id: guest.customerId, label: guest.name })}
      renderItem={(guest) => <GuestItem guest={guest} />}
      value={value?.kind === 'existing' ? [value.id] : []}
      onValueChange={([id]) => pickId(id)}
      onSearchChange={setSearch}
      searchPlaceholder={t('Search by name, email or phone')}
      noneLabel={noneLabel}
      loading={guests.isPending}
      error={guests.error}
      renderCreate={(typed) => (
        <Command.Item value="__new__" onSelect={() => onPick({ kind: 'new', name: typed })}>
          <IconPlus />
          {typed
            ? t('add-new-guest', 'Add new guest "{{name}}"', { name: typed })
            : t('Add new guest')}
        </Command.Item>
      )}
    />
  );
};

const shownOf = (pick: GuestPick, newGuest: string) => {
  if (pick?.kind === 'existing') return pick.name;

  if (pick?.kind === 'new') return [newGuest, pick.name].filter(Boolean).join(': ');

  return '';
};

export const GuestField = ({
  label,
  value,
  onChange,
  noneLabel,
}: {
  label: string;
  value: GuestPick;
  onChange: (pick: GuestPick) => void;
  noneLabel?: string;
}) => {
  const { t } = useTranslation('pms');

  return (
    <PickerField
      label={label}
      shown={shownOf(value, t('New guest'))}
      placeholder={noneLabel ?? t('Pick a guest')}
    >
      {(close) => (
        <GuestList
          value={value}
          noneLabel={noneLabel}
          onPick={(pick) => {
            onChange(pick);
            close();
          }}
        />
      )}
    </PickerField>
  );
};

const splitName = (name: string) => {
  const [firstName = '', ...rest] = name.split(/\s+/).filter(Boolean);

  return { firstName, lastName: rest.join(' ') };
};

export const NewGuestFields = ({ name }: { name: string }) => {
  const { t } = useTranslation('pms');
  const seed = splitName(name);

  return (
    <>
      <FormInput
        key={`first-${name}`}
        label={t('First name')}
        name="firstName"
        required
        defaultValue={seed.firstName}
      />
      <FormInput
        key={`last-${name}`}
        label={t('Last name')}
        name="lastName"
        defaultValue={seed.lastName}
      />
      <FormInput label={t('Phone')} name="phone" type="tel" minLength={3} maxLength={40} />
      <FormInput label={t('Email')} name="email" type="email" />
    </>
  );
};

export const newGuestOf = (form: FormData) => ({
  firstName: text(form, 'firstName'),
  lastName: text(form, 'lastName'),
  phone: text(form, 'phone'),
  email: text(form, 'email'),
});
