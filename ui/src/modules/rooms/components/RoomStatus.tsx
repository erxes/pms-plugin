import { addDays } from '@pms/api/dates';
import { IconBarrierBlock } from '@tabler/icons-react';
import { useMutation } from '@tanstack/react-query';
import { Button, cn } from 'erxes-ui';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { DayText } from '~/components/Cells.tsx';
import { RowDate } from '~/components/DateRows.tsx';
import { PanelForm, RowInput, RowSelect, RowTextarea } from '~/components/Panel.tsx';
import { RecordRows } from '~/components/RecordRows.tsx';
import { StatusBadge } from '~/components/StatusBadge.tsx';
import { useAccess } from '~/lib/access.tsx';
import type { Room } from '~/lib/api.ts';
import { FIELD_ICONS } from '~/lib/fieldIcons.ts';
import { optional, text } from '~/lib/form.ts';
import { useAfterChange, useAfterSave } from '~/lib/mutate.ts';
import { useHotelToday } from '~/lib/property.tsx';
import { orpc } from '~/orpc.ts';
import { TabBody, tabRowSize } from '~/components/TabBody.tsx';
import { EDITABLE_ROOM_STATUSES, ROOM_BLOCK_KINDS } from '@/rooms/constants/roomOptions.ts';
import type { Block } from '@/rooms/types/roomBlocks.ts';
import { useRoomBlocks } from '@/rooms/hooks/useRoomBlocks.ts';

export const StatusForm = ({ room, onDone }: { room: Room; onDone: () => void }) => {
  const { t } = useTranslation('pms');
  const setStatus = useMutation(orpc.room.setStatus.mutationOptions(useAfterSave(onDone)));
  const allowed = EDITABLE_ROOM_STATUSES.filter((status) => status !== room.status);

  const save = (form: FormData) =>
    setStatus.mutate({
      id: room.id,
      status: allowed.find((status) => status === text(form, 'status')) ?? 'vacant_clean',
      reason: text(form, 'reason'),
    });

  return (
    <PanelForm
      save={save}
      onCancel={onDone}
      pending={setStatus.isPending}
      error={setStatus.error}
      submit={t('Change status')}
    >
      <RowSelect
        label={t('Status')}
        icon={FIELD_ICONS.status}
        name="status"
        required
        options={allowed}
        defaultValue={allowed[0]}
      />
      <RowInput label={t('Reason')} icon={FIELD_ICONS.note} name="reason" maxLength={200} />
    </PanelForm>
  );
};

export const BlockForm = ({ room, onDone }: { room: Room; onDone: () => void }) => {
  const { t } = useTranslation('pms');
  const today = useHotelToday(room.propertyId);
  // Two pickers, not a range: a range picker with its start filled in takes the first click as
  // the end.
  const [fromDate, setFromDate] = useState(today);
  const block = useMutation(orpc.room.block.mutationOptions(useAfterSave(onDone)));

  const save = (form: FormData) =>
    block.mutate({
      roomId: room.id,
      kind: ROOM_BLOCK_KINDS.find((kind) => kind === text(form, 'kind')) ?? 'out_of_order',
      fromDate: text(form, 'fromDate') || undefined,
      toDate: optional(form, 'toDate'),
      reason: text(form, 'reason'),
    });

  return (
    <PanelForm
      save={save}
      onCancel={onDone}
      pending={block.isPending}
      error={block.error}
      submit={t('Take out')}
    >
      <RowSelect
        label={t('Kind')}
        icon={FIELD_ICONS.status}
        name="kind"
        options={ROOM_BLOCK_KINDS}
        names={{ out_of_order: t('Out of order'), out_of_service: t('Out of service') }}
        defaultValue="out_of_order"
      />
      <RowDate
        label={t('Start date')}
        icon={FIELD_ICONS.date}
        name="fromDate"
        required
        value={fromDate}
        onChange={setFromDate}
      />
      <RowDate
        label={t('End date')}
        icon={FIELD_ICONS.date}
        name="toDate"
        min={addDays(fromDate, 1)}
        hint={t('until-released-end', 'No end date: until released')}
      />
      <RowTextarea label={t('Reason')} icon={FIELD_ICONS.note} name="reason" required rows={3} />
    </PanelForm>
  );
};

const BlockLine = ({ block, release }: { block: Block; release?: () => void }) => {
  const { t } = useTranslation('pms');
  const lastDay = block.toDate ? addDays(block.toDate, -1) : null;

  return (
    <li className={cn('flex items-center gap-2 rounded-md', tabRowSize)}>
      <span className="flex min-w-0 flex-1 flex-col gap-0.5">
        <span className="flex flex-wrap items-center gap-2">
          <StatusBadge status={block.releasedAt ? 'released' : block.kind} />
          <span className="text-muted-foreground">
            <DayText value={block.fromDate} />
            {!lastDay && (
              <>
                {' '}
                {'–'} {t('Until released')}
              </>
            )}
            {lastDay && lastDay > block.fromDate && (
              <>
                {' '}
                {'–'} <DayText value={lastDay} />
              </>
            )}
          </span>
        </span>
        {block.reason && <span className="wrap-anywhere">{block.reason}</span>}
      </span>
      {release && (
        <Button variant="secondary" size="sm" onClick={release}>
          {t('Release')}
        </Button>
      )}
    </li>
  );
};

export const RoomBlocksList = ({ room }: { room: Room }) => {
  const { t } = useTranslation('pms');
  const { can } = useAccess();
  const blocks = useRoomBlocks(room, false);
  const release = useMutation(orpc.room.unblock.mutationOptions(useAfterChange()));
  const manage = can('pms.room.status');

  return (
    <TabBody>
      <RecordRows
        loading={blocks.isPending}
        error={blocks.error}
        empty={!blocks.items.length && t('No room blocks')}
        icon={IconBarrierBlock}
        hint={t(
          'no-room-blocks-hint',
          'Taking the room out of order or service blocks it for those days.',
        )}
      >
        {blocks.items.map((block) => (
          <BlockLine
            key={block.id}
            block={block}
            release={
              manage && !block.releasedAt && !release.isPending
                ? () => release.mutate({ id: block.id })
                : undefined
            }
          />
        ))}
      </RecordRows>
    </TabBody>
  );
};
