import { useMutation, useQuery } from '@tanstack/react-query';
import type { TRecordDraftProps } from 'erxes-ui';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import {
  Loaded,
  PanelForm,
  RowInput,
  RowSelect,
  RowSwitch,
  RowTextarea,
} from '~/components/Panel.tsx';
import { RowDate } from '~/components/DateRows.tsx';
import { MemberField } from '~/components/MemberField.tsx';
import { CATEGORIES } from '@/maintenance/constants/categories.ts';
import { PRIORITIES } from '@/housekeeping/constants/tasks.ts';
import { FIELD_ICONS } from '~/lib/fieldIcons.ts';
import { checked, stringOf, text } from '~/lib/form.ts';
import { useAfterSave } from '~/lib/mutate.ts';
import { usePropertyAtOpen } from '~/lib/property.tsx';
import { orpc } from '~/orpc.ts';
import { PropertyInput } from '@/rooms/Pickers.tsx';
import { RoomSelect } from '@/rooms/components/RoomSelect.tsx';
import { roomOf } from '@/rooms/utils/roomOf.ts';
import type { OrderRecord } from '@/maintenance/types/order.ts';
import { fieldsOf } from '@/maintenance/utils/orderValues.ts';

/** When the work should happen, as two rows in the form's grid; the end can't come first. */
const PlannedRows = ({ order }: { order?: OrderRecord }) => {
  const { t } = useTranslation('pms');
  const [start, setStart] = useState(order?.plannedStart ?? '');

  return (
    <>
      <RowDate
        label={t('Planned start')}
        hint={t('planned-hint', 'Leave empty until the day is known.')}
        icon={FIELD_ICONS.date}
        name="plannedStart"
        value={start}
        onChange={setStart}
      />
      <RowDate
        label={t('Planned end')}
        icon={FIELD_ICONS.date}
        name="plannedEnd"
        defaultValue={order?.plannedEnd ?? ''}
        min={start || undefined}
      />
    </>
  );
};

const Fields = ({ order, propertyId }: { order?: OrderRecord; propertyId: string | undefined }) => {
  const { t } = useTranslation('pms');

  return (
    <>
      <RowTextarea
        label={t('Description')}
        icon={FIELD_ICONS.description}
        name="description"
        required
        rows={3}
        defaultValue={order?.description}
      />
      <RowInput
        label={t('Asset')}
        icon={FIELD_ICONS.asset}
        name="asset"
        defaultValue={order?.asset}
      />
      <RowSelect
        label={t('Category')}
        icon={FIELD_ICONS.category}
        name="category"
        options={CATEGORIES}
        defaultValue={order?.category ?? 'other'}
      />
      <RowSelect
        label={t('Priority')}
        icon={FIELD_ICONS.priority}
        name="priority"
        options={PRIORITIES}
        defaultValue={order?.priority ?? 'normal'}
      />
      <MemberField
        label={t('Assignee')}
        name="assigneeId"
        defaultValue={order?.assigneeId}
        propertyId={propertyId}
        work="maintenance"
      />
      <PlannedRows order={order} />
    </>
  );
};

export const ChangeForm = ({ order, done }: { order: OrderRecord; done: () => void }) => {
  const update = useMutation(orpc.maintenance.update.mutationOptions(useAfterSave(done)));

  return (
    <PanelForm
      save={(form) => update.mutateAsync({ id: order.id, ...fieldsOf(form) })}
      onCancel={done}
      pending={update.isPending}
      error={update.error}
    >
      <Fields order={order} propertyId={order.propertyId} />
    </PanelForm>
  );
};

const NewOrderForm = ({
  propertyId,
  roomId,
  onCreated,
  onCancel,
}: {
  propertyId?: string;
  roomId?: string;
  onCreated: (id: string) => void;
  onCancel: () => void;
}) => {
  const { t } = useTranslation('pms');
  const { property } = usePropertyAtOpen();
  const current = propertyId ?? property?.id;
  const [room, setRoom] = useState(roomId ?? null);

  const create = useMutation(
    orpc.maintenance.create.mutationOptions(useAfterSave((order) => onCreated(order.id))),
  );

  const save = (form: FormData) =>
    create.mutate({
      propertyId: text(form, 'propertyId'),
      roomId: roomOf(form),
      outOfOrder: checked(form, 'outOfOrder'),
      ...fieldsOf(form),
    });

  return (
    <PanelForm
      save={save}
      onCancel={onCancel}
      pending={create.isPending}
      error={create.error}
      submit={t('Create order')}
      next={t('order-next', 'The assignee sees it in Maintenance and starts it from there.')}
    >
      <PropertyInput value={current} />
      {current && (
        <RoomSelect
          propertyId={current}
          defaultValue={roomId}
          noneLabel={t('No room')}
          onChange={setRoom}
        />
      )}
      <Fields propertyId={current} />
      {room && (
        <RowSwitch
          label={t('maintenance-block-bookings', 'Block room bookings')}
          hint={t(
            'maintenance-block-days',
            'The room is blocked for the planned dates, including the last day. Without an end date the block stays until it is released.',
          )}
          icon={FIELD_ICONS.room}
          name="outOfOrder"
        />
      )}
    </PanelForm>
  );
};

const ForRoom = ({
  roomId,
  ...props
}: {
  roomId: string;
  onCreated: (id: string) => void;
  onCancel: () => void;
}) => {
  const room = useQuery(orpc.room.get.queryOptions({ input: { id: roomId } }));

  return (
    <Loaded query={room}>
      {(found) => <NewOrderForm propertyId={found.propertyId} roomId={found.id} {...props} />}
    </Loaded>
  );
};

export const OrderNew = ({ defaults, onCreated, onCancel }: TRecordDraftProps) => {
  const roomId = stringOf(defaults.roomId);

  return roomId ? (
    <ForRoom roomId={roomId} onCreated={onCreated} onCancel={onCancel} />
  ) : (
    <NewOrderForm
      propertyId={stringOf(defaults.propertyId)}
      onCreated={onCreated}
      onCancel={onCancel}
    />
  );
};
