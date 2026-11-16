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
import { RowRange } from '~/components/DateRows.tsx';
import { MemberField } from '~/components/MemberField.tsx';
import { CATEGORIES, pick, PRIORITIES } from '@/housekeeping/options.ts';
import type { Inputs, Outputs } from '~/lib/api.ts';
import { FIELD_ICONS } from '~/lib/fieldIcons.ts';
import { checked, optional, text } from '~/lib/form.ts';
import { useAfterChange } from '~/lib/mutate.ts';
import { useProperty } from '~/lib/property.tsx';
import { orpc } from '~/orpc.ts';
import { PropertyRow, RoomSelect, roomOf } from '@/rooms/Pickers.tsx';

export type OrderRecord = Outputs['maintenance']['get'];

export const ORDER_STATUSES = [
  'open',
  'in_progress',
  'completed',
  'closed',
  'cancelled',
] as const satisfies NonNullable<Inputs['maintenance']['list']['statuses']>;

const fieldsOf = (form: FormData) => ({
  asset: text(form, 'asset'),
  category: pick(CATEGORIES, text(form, 'category'), 'other'),
  description: text(form, 'description'),
  priority: pick(PRIORITIES, text(form, 'priority'), 'normal'),
  assigneeId: optional(form, 'assigneeId'),
  plannedStart: optional(form, 'plannedStart'),
  plannedEnd: optional(form, 'plannedEnd'),
});

const Fields = ({ order }: { order?: OrderRecord }) => {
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
        icon={FIELD_ICONS.category}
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
      <MemberField label={t('Assignee')} name="assigneeId" defaultValue={order?.assigneeId} />
      <RowRange
        label={t('Planned')}
        hint={t('planned-hint', 'When the work should happen, if known')}
        icon={FIELD_ICONS.date}
        names={['plannedStart', 'plannedEnd']}
        defaultValue={{ from: order?.plannedStart ?? '', to: order?.plannedEnd ?? '' }}
      />
    </>
  );
};

export const ChangeForm = ({ order, done }: { order: OrderRecord; done: () => void }) => {
  const { t } = useTranslation('pms');
  const update = useMutation(orpc.maintenance.update.mutationOptions(useAfterChange(done)));

  return (
    <PanelForm
      save={(form) => update.mutate({ id: order.id, ...fieldsOf(form) })}
      onCancel={done}
      pending={update.isPending}
      error={update.error}
      submit={t('Save')}
    >
      <Fields order={order} />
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
  const { property } = useProperty();
  const [chosen, setChosen] = useState<string>();
  const current = chosen ?? propertyId ?? property?.id;
  const [room, setRoom] = useState(roomId ?? null);

  const create = useMutation(
    orpc.maintenance.create.mutationOptions(useAfterChange((order) => onCreated(order.id))),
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
      <PropertyRow value={current} onChange={setChosen} />
      {current && (
        <RoomSelect
          propertyId={current}
          defaultValue={chosen ? undefined : roomId}
          noneLabel={t('No room')}
          onChange={setRoom}
        />
      )}
      <Fields />
      {room && (
        <RowSwitch
          label={t('Out of order')}
          hint={t('out-of-order-hint', 'Nobody can book the room until the order is done')}
          icon={FIELD_ICONS.room}
          name="outOfOrder"
        />
      )}
    </PanelForm>
  );
};

const stringOf = (value: unknown) => (typeof value === 'string' ? value : undefined);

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
