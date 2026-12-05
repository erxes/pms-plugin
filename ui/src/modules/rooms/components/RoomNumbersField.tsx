import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { RowTextarea } from '~/components/Panel.tsx';
import { FIELD_ICONS } from '~/lib/fieldIcons.ts';
import { MAX_BATCH_ROOMS, roomNumbers } from '@/rooms/utils/roomNumbers.ts';

export const useRoomNumberIssue = (parsed: ReturnType<typeof roomNumbers>) => {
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

/** Room numbers typed as a list or a 301..320 range, named `numbers`, with the rooms they make. */
export const RoomNumbersField = ({
  required,
  disabled,
  onChange,
}: {
  required?: boolean;
  disabled?: boolean;
  onChange?: () => void;
}) => {
  const { t } = useTranslation('pms');
  const [entry, setEntry] = useState('');
  const parsed = roomNumbers(entry);
  const issue = useRoomNumberIssue(parsed);

  return (
    <>
      <RowTextarea
        label={t('Room numbers', 'Room numbers')}
        icon={FIELD_ICONS.number}
        name="numbers"
        rows={required ? 4 : 2}
        required={required}
        error={issue}
        value={entry}
        disabled={disabled}
        onChange={(event) => {
          setEntry(event.target.value);
          onChange?.();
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
    </>
  );
};
