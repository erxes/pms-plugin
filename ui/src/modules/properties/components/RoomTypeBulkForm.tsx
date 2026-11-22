import { useMutation, useQuery } from '@tanstack/react-query';
import { toast } from 'erxes-ui';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { PanelForm, RowTextarea } from '~/components/Panel.tsx';
import { FIELD_ICONS } from '~/lib/fieldIcons.ts';
import { useAfterSave } from '~/lib/mutate.ts';
import { useProperty } from '~/lib/property.tsx';
import { orpc } from '~/orpc.ts';
import { MAX_BATCH_ROOM_TYPES, roomTypeBatch } from '@/properties/utils/roomTypeBatch.ts';
import { PropertyRow } from '@/rooms/Pickers.tsx';

type Drafts = NonNullable<ReturnType<typeof roomTypeBatch>['drafts']>;

const Preview = ({ drafts }: { drafts: Drafts }) => {
  const { t } = useTranslation('pms');

  return (
    <div className="max-h-56 overflow-auto rounded-md border">
      <table className="w-full border-collapse text-xs">
        <caption className="border-b px-2 py-1.5 text-left font-medium">
          {t('bulk-room-types-preview', 'Room types to add ({{count}})', { count: drafts.length })}
        </caption>
        <thead className="sticky top-0 bg-muted">
          <tr>
            <th scope="col" className="p-2 text-left">
              {t('Name')}
            </th>
            <th scope="col" className="p-2 text-left">
              {t('Code')}
            </th>
            <th scope="col" className="p-2 text-right">
              {t('Max guests')}
            </th>
            <th scope="col" className="p-2 text-right">
              {t('Max children')}
            </th>
          </tr>
        </thead>
        <tbody>
          {drafts.map(({ name, code, maxOccupancy, maxChildren }) => (
            <tr key={code} className="border-t">
              <td className="p-2 wrap-anywhere">{name}</td>
              <td className="p-2">{code}</td>
              <td className="p-2 text-right tabular-nums">{maxOccupancy}</td>
              <td className="p-2 text-right tabular-nums">{maxChildren}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
};

const useInputIssue = (parsed: ReturnType<typeof roomTypeBatch>) => {
  const { t } = useTranslation('pms');

  const errors = {
    limit: t('bulk-room-types-limit', 'Add up to {{max}} room types at a time.', {
      max: MAX_BATCH_ROOM_TYPES,
    }),
    columns: t('bulk-room-types-columns', 'Check the name and columns on line {{line}}.', {
      line: parsed.line,
    }),
    occupancy: t(
      'bulk-room-types-occupancy',
      'Enter 1–50 guests on line {{line}}. Children must fit within that total.',
      { line: parsed.line },
    ),
    duplicate: t(
      'bulk-room-types-duplicate',
      'The room type {{name}} on line {{line}} already exists.',
      {
        name: parsed.name,
        line: parsed.line,
      },
    ),
  };

  return parsed.issue && errors[parsed.issue];
};

export const RoomTypeBulkForm = ({
  initialPropertyId,
  onClose,
}: {
  initialPropertyId?: string;
  onClose: () => void;
}) => {
  const { t } = useTranslation('pms');
  const { property } = useProperty();
  const [chosen, setChosen] = useState<string>();
  const [entry, setEntry] = useState('');
  const propertyId = chosen ?? initialPropertyId ?? property?.id;

  const types = useQuery(
    orpc.roomType.list.queryOptions({
      input: { propertyId },
      enabled: Boolean(propertyId),
    }),
  );

  const parsed = roomTypeBatch(entry, types.data?.items ?? []);
  const issue = useInputIssue(parsed);

  const create = useMutation(
    orpc.roomType.createMany.mutationOptions(
      useAfterSave(({ count }) => {
        toast({ title: t('bulk-room-types-added', 'Room types added ({{count}})', { count }) });
        onClose();
      }),
    ),
  );

  return (
    <PanelForm
      save={() => {
        if (!propertyId || !types.data || !parsed.drafts?.length || create.isPending) return;

        create.mutate(
          { propertyId, roomTypes: parsed.drafts },
          { onError: () => void types.refetch() },
        );
      }}
      onCancel={onClose}
      pending={create.isPending}
      error={types.error ?? create.error}
      submit={t('Create room types', 'Create room types')}
    >
      <PropertyRow value={propertyId} onChange={setChosen} />
      <RowTextarea
        label={t('Room types')}
        icon={FIELD_ICONS.roomType}
        name="types"
        rows={5}
        required
        error={issue}
        value={entry}
        disabled={create.isPending}
        onChange={(event) => {
          setEntry(event.target.value);
          create.reset();
        }}
        hint={t(
          'bulk-room-types-hint',
          'Enter one name per line, or paste Excel columns in this order: name, max guests, max children. Without capacities, each type fits 2 adults.',
        )}
      />
      {types.data && Boolean(parsed.drafts?.length) && <Preview drafts={parsed.drafts ?? []} />}
    </PanelForm>
  );
};
