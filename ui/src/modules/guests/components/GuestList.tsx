import { IconPlus } from '@tabler/icons-react';
import { Command, EntityPicker } from 'erxes-ui';
import { useTranslation } from 'react-i18next';
import { useGuestSearch } from '@/guests/hooks/useGuestSearch.ts';
import type { GuestListProps } from '@/guests/types/picker.ts';
import { GuestItem } from './GuestItem.tsx';

export const GuestList = ({ value, noneLabel, existingOnly, onPick }: GuestListProps) => {
  const { t } = useTranslation('pms');
  const { guests, items, setSearch } = useGuestSearch();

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
      renderCreate={
        existingOnly
          ? undefined
          : (typed) => (
              <Command.Item value="__new__" onSelect={() => onPick({ kind: 'new', name: typed })}>
                <IconPlus />
                {typed
                  ? t('add-new-guest', 'Add new guest "{{name}}"', { name: typed })
                  : t('Add new guest')}
              </Command.Item>
            )
      }
    />
  );
};
