import { useMutation } from '@tanstack/react-query';
import { fromAmountInput } from 'erxes-ui';
import { atom, useAtom } from 'jotai';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { ActiveProperty } from '~/components/Page.tsx';
import { useAfterChange } from '~/lib/mutate.ts';
import { useUnsaved } from '~/lib/unsaved.ts';
import { orpc } from '~/orpc.ts';
import {
  newOpeningType,
  openingInventory,
  type OpeningTypeDraft,
} from '@/calendar/utils/openingInventory.ts';
import { MAX_BATCH_ROOM_TYPES, nextRoomTypeCode } from '@/properties/utils/roomTypeBatch.ts';

// AppLayout remounts its children when switching between its desktop and mobile sidebar.
const draftAtom = atom<{ propertyId: string; rows: OpeningTypeDraft[] } | null>(null);

export const useOpeningRooms = (property: ActiveProperty, canPrice: boolean) => {
  const { t } = useTranslation('pms');
  const [stored, setDraft] = useAtom(draftAtom);
  const [initial] = useState(() => [newOpeningType(t('standard-room', 'Standard'))]);
  const rows = stored?.propertyId === property.id ? stored.rows : initial;
  const setRows = (next: OpeningTypeDraft[]) => setDraft({ propertyId: property.id, rows: next });
  const inventory = openingInventory(rows);

  const after = useAfterChange(() =>
    setDraft((current) => (current?.propertyId === property.id ? null : current)),
  );

  const create = useMutation(orpc.roomType.createMany.mutationOptions(after));
  const saving = create.isPending || create.isSuccess;

  useUnsaved(rows !== initial && !saving);

  const save = () => {
    if (!inventory.valid || saving) return;

    const codes = new Set<string>();

    const roomTypes = inventory.groups.map(({ name, rooms, nightly }) => ({
      name: name.trim(),
      code: nextRoomTypeCode(name, codes),
      rooms,
      price: canPrice && nightly ? fromAmountInput(nightly, property.currency) : undefined,
    }));

    create.mutate({ propertyId: property.id, roomTypes });
  };

  return {
    ...inventory,
    saving,
    error: create.error,
    save,
    change: (id: string, fields: Partial<Pick<OpeningTypeDraft, 'name' | 'entry' | 'nightly'>>) =>
      setRows(rows.map((row) => (row.id === id ? { ...row, ...fields } : row))),
    add: () => setRows([...rows, newOpeningType()]),
    canAdd: rows.length < MAX_BATCH_ROOM_TYPES,
    remove: (id: string) => setRows(rows.filter((row) => row.id !== id)),
  };
};
