import { useMutation } from '@tanstack/react-query';
import { toast } from 'erxes-ui';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { PanelForm, RowTextarea } from '~/components/Panel.tsx';
import { FIELD_ICONS } from '~/lib/fieldIcons.ts';
import { text } from '~/lib/form.ts';
import { useAfterSave } from '~/lib/mutate.ts';
import { orpc } from '~/orpc.ts';
import type { RoomDefaults } from '@/rooms/types/roomForm.ts';
import { roomLocationFields } from '@/rooms/utils/roomFields.ts';
import { MAX_BATCH_ROOMS, roomNumbers } from '@/rooms/utils/roomNumbers.ts';
import { RoomFields, RoomPlace } from './RoomForm.tsx';

const useInputIssue = (parsed: ReturnType<typeof roomNumbers>) => {
  const { t } = useTranslation('pms');

  const errors = {
    range: t('bulk-rooms-range', 'Use a range like 301..320 for {{value}}.', {
      value: parsed.value,
    }),
    limit: t('bulk-rooms-limit', 'Add up to {{max}} rooms at a time.', { max: MAX_BATCH_ROOMS }),
    length: t('bulk-rooms-length', 'Room number {{value}} is longer than 30 characters.', {
      value: parsed.value,
    }),
    duplicate: t('bulk-rooms-duplicate', 'Room number {{value}} appears twice.', {
      value: parsed.value,
    }),
  };

  return parsed.issue && errors[parsed.issue];
};

export const RoomBulkForm = ({
  defaults,
  onClose,
}: {
  defaults: RoomDefaults;
  onClose: () => void;
}) => {
  const { t } = useTranslation('pms');
  const [entry, setEntry] = useState('');
  const parsed = roomNumbers(entry);
  const issue = useInputIssue(parsed);

  const create = useMutation(
    orpc.room.createMany.mutationOptions(
      useAfterSave(({ count }) => {
        toast({ title: t('bulk-rooms-added', 'Rooms added ({{count}})', { count }) });
        onClose();
      }),
    ),
  );

  return (
    <PanelForm
      save={(form) => {
        if (!parsed.numbers?.length || create.isPending) return;

        create.mutate({
          ...roomLocationFields(form),
          propertyId: text(form, 'propertyId'),
          numbers: parsed.numbers,
        });
      }}
      onCancel={onClose}
      pending={create.isPending}
      error={create.error}
      submit={t('Create rooms', 'Create rooms')}
    >
      <RoomPlace defaults={defaults} />
      <RowTextarea
        label={t('Room numbers', 'Room numbers')}
        icon={FIELD_ICONS.number}
        name="numbers"
        rows={4}
        required
        error={issue}
        value={entry}
        disabled={create.isPending}
        onChange={(event) => {
          setEntry(event.target.value);
          create.reset();
        }}
        hint={t(
          'bulk-rooms-hint',
          'Enter numbers on separate lines or separated by commas. Use 301..320 for a range.',
        )}
      />
      {Boolean(parsed.numbers?.length) && (
        <div className="space-y-1.5 rounded-md border p-2">
          <output className="text-xs font-medium">
            {t('bulk-rooms-preview', 'Rooms to add ({{count}})', { count: parsed.numbers?.length })}
          </output>
          <ul className="flex max-h-28 flex-wrap gap-1 overflow-auto">
            {parsed.numbers?.map((number) => (
              <li key={number} className="rounded-sm bg-muted px-1.5 py-0.5 text-xs">
                {number}
              </li>
            ))}
          </ul>
        </div>
      )}
      <RoomFields />
    </PanelForm>
  );
};
