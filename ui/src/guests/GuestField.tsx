import { IconPlus } from '@tabler/icons-react';
import { useQuery } from '@tanstack/react-query';
import { Combobox, Command, EntityPicker, Popover } from 'erxes-ui';
import { useDeferredValue, useId, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { FormInput } from '../components/Forms.tsx';
import { Field } from '../components/Page.tsx';
import type { Guest } from '../lib/api.ts';
import { fullName } from '../lib/format.ts';
import { orpc } from '../orpc.ts';

export type GuestPick =
  | { kind: 'existing'; id: string; name: string }
  | { kind: 'new'; name: string }
  | null;

const GuestItem = ({ guest }: { guest: Guest }) => (
  <span className="flex flex-col">
    <span>{fullName(guest)}</span>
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
    const guest = items.find((candidate) => candidate.id === id);

    onPick(guest ? { kind: 'existing', id: guest.id, name: fullName(guest) } : null);
  };

  return (
    <EntityPicker
      items={items}
      itemKey={(guest) => ({ id: guest.id, label: fullName(guest) })}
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
  const id = useId();
  const [open, setOpen] = useState(false);

  return (
    <Field label={label} htmlFor={id}>
      <Popover open={open} onOpenChange={setOpen}>
        <Combobox.Trigger id={id} className="w-full">
          <Combobox.Value
            value={shownOf(value, t('New guest'))}
            placeholder={noneLabel ?? t('Pick a guest')}
          />
        </Combobox.Trigger>
        <Combobox.Content>
          <GuestList
            value={value}
            noneLabel={noneLabel}
            onPick={(pick) => {
              onChange(pick);
              setOpen(false);
            }}
          />
        </Combobox.Content>
      </Popover>
    </Field>
  );
};

const splitName = (name: string) => {
  const [firstName = '', ...rest] = name.split(/\s+/).filter(Boolean);

  return { firstName, lastName: rest.join(' ') };
};

export const NewGuestName = ({ name }: { name: string }) => {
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
    </>
  );
};
