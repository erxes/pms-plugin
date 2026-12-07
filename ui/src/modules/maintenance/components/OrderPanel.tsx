import { RecordDescription } from '~/components/RecordDescription.tsx';
import {
  IconBarrierBlock,
  IconCheck,
  IconCircleCheck,
  IconLockOpen,
  IconPencil,
  IconPlayerPlay,
  IconX,
} from '@tabler/icons-react';
import { useMutation, useQuery } from '@tanstack/react-query';
import type { TRecordSlotProps } from 'erxes-ui';
import { usePanelExpanded, useConfirm, useOpenRecord } from 'erxes-ui';
import { useTranslation } from 'react-i18next';
import { DateTimeText, DayText, Money, RowButton, YesNo } from '~/components/Cells.tsx';
import { ActionsMenu, WithActions } from '~/components/Actions.tsx';
import { RecordNotes } from '~/components/RecordNotes.tsx';
import type { DetailAction } from '~/components/Actions.tsx';
import { DetailRow, DetailSection, Loaded, PanelTitle } from '~/components/Panel.tsx';
import { StatusBadge } from '~/components/StatusBadge.tsx';
import { useAccess } from '~/lib/access.tsx';
import { FIELD_ICONS } from '~/lib/fieldIcons.ts';
import { useLabel } from '~/lib/format.ts';
import { useAfterChange } from '~/lib/mutate.ts';
import { RECORDS } from '~/lib/records.ts';
import { MemberName } from '~/components/MemberField.tsx';
import { orpc } from '~/orpc.ts';
import { ChangeForm } from './OrderForm.tsx';
import type { OrderRecord } from '@/maintenance/types/order.ts';
import { CancelForm, CompleteForm } from './OrderForms.tsx';
import { useCurrency } from '@/maintenance/hooks/useMaintenanceCurrency.ts';
import { useConfirmLabels } from '~/lib/confirm.ts';
import { isActive } from '@/maintenance/utils/orderValues.ts';

const useOne = (id: string) => useQuery(orpc.maintenance.get.queryOptions({ input: { id } }));

export const OrderTitle = ({ contentId }: TRecordSlotProps) => {
  const order = useOne(contentId);

  return (
    <PanelTitle loading={order.isPending} error={order.error} status={order.data?.status}>
      {order.data?.number}
    </PanelTitle>
  );
};

export const OrderActions = ({ contentId }: TRecordSlotProps) => {
  const { t } = useTranslation('pms');
  const { can } = useAccess();
  const { confirm } = useConfirm();
  const confirmLabels = useConfirmLabels();
  const after = useAfterChange();
  const start = useMutation(orpc.maintenance.start.mutationOptions(after));
  const close = useMutation(orpc.maintenance.close.mutationOptions(after));
  const block = useMutation(orpc.maintenance.setOutOfOrder.mutationOptions(after));
  const order = useOne(contentId);

  if (!order.data) return null;

  const { status, roomId, outOfOrder } = order.data;
  const active = isActive(order.data);

  const blockable =
    can('pms.maintenance.manage') && roomId !== null && (active || status === 'completed');

  return (
    <ActionsMenu
      label={t('Order actions')}
      actions={[
        {
          label: t('Start'),
          icon: IconPlayerPlay,
          hidden: status !== 'open' || !can('pms.maintenance.work'),
          onClick: () => start.mutate({ id: contentId }),
        },
        {
          label: t('Out of order'),
          icon: IconBarrierBlock,
          hidden: !blockable || outOfOrder,
          onClick: () => block.mutate({ id: contentId, outOfOrder: true }),
        },
        {
          label: t('Back in order'),
          icon: IconLockOpen,
          hidden: !blockable || !outOfOrder,
          onClick: () => block.mutate({ id: contentId, outOfOrder: false }),
        },
        {
          label: t('Close'),
          icon: IconCircleCheck,
          hidden: status !== 'completed' || !can('pms.maintenance.close'),
          onClick: () =>
            void confirm({
              message: t('Close this order and release the room?'),
              options: confirmLabels,
            }).then(() => close.mutate({ id: contentId })),
        },
      ]}
    />
  );
};

const useDetailActions = (order: OrderRecord): DetailAction[] => {
  const { t } = useTranslation('pms');
  const { can } = useAccess();
  const active = isActive(order);
  const manage = active && can('pms.maintenance.manage');

  return [
    {
      key: 'change',
      label: t('Change'),
      icon: IconPencil,
      hidden: !manage,
      form: (done) => <ChangeForm order={order} done={done} />,
    },
    {
      key: 'complete',
      label: t('Complete'),
      icon: IconCheck,
      hidden: !active || !can('pms.maintenance.work'),
      form: (done) => <CompleteForm order={order} done={done} />,
    },
    {
      key: 'cancel',
      destructive: true,
      label: t('Cancel order'),
      icon: IconX,
      hidden: !manage,
      form: (done) => <CancelForm order={order} done={done} />,
    },
  ];
};

const RoomLink = ({ order }: { order: OrderRecord }) => {
  const { t } = useTranslation('pms');
  const { open } = useOpenRecord();
  const { roomId, roomNumber } = order;

  if (!roomId || !roomNumber) return null;

  return (
    <RowButton onClick={() => open({ contentType: RECORDS.room.type, contentId: roomId })}>
      {t('Room {{number}}', { number: roomNumber })}
    </RowButton>
  );
};

const Facts = ({ order }: { order: OrderRecord }) => {
  const { t } = useTranslation('pms');
  const expanded = usePanelExpanded();
  const valueName = useLabel();

  return (
    <DetailSection title={t('Order')}>
      <DetailRow label={t('Property')} icon={FIELD_ICONS.property}>
        {order.propertyName}
      </DetailRow>
      <DetailRow label={t('Room')} icon={FIELD_ICONS.room}>
        {order.roomId && <RoomLink order={order} />}
      </DetailRow>
      <DetailRow label={t('Asset')} icon={FIELD_ICONS.category}>
        {order.asset}
      </DetailRow>
      <DetailRow label={t('Category')} icon={FIELD_ICONS.category}>
        {valueName(order.category)}
      </DetailRow>
      <DetailRow label={t('Priority')} icon={FIELD_ICONS.priority}>
        <StatusBadge status={order.priority} />
      </DetailRow>
      <DetailRow label={t('Assignee')} icon={FIELD_ICONS.member}>
        <MemberName id={order.assigneeId} />
      </DetailRow>
      <DetailRow label={t('Out of order')} icon={FIELD_ICONS.status}>
        <YesNo value={order.outOfOrder} />
      </DetailRow>
      {!expanded && (
        <DetailRow label={t('Description')} icon={FIELD_ICONS.description}>
          {order.description}
        </DetailRow>
      )}
    </DetailSection>
  );
};

const Progress = ({ order }: { order: OrderRecord }) => {
  const { t } = useTranslation('pms');
  const currency = useCurrency(order);
  const time = FIELD_ICONS.time;

  return (
    <DetailSection title={t('Progress')}>
      <DetailRow label={t('Planned start')} icon={FIELD_ICONS.date}>
        {order.plannedStart && <DayText value={order.plannedStart} />}
      </DetailRow>
      <DetailRow label={t('Planned end')} icon={FIELD_ICONS.date}>
        {order.plannedEnd && <DayText value={order.plannedEnd} />}
      </DetailRow>
      <DetailRow label={t('Started')} icon={time}>
        {order.startedAt && <DateTimeText propertyId={order.propertyId} value={order.startedAt} />}
      </DetailRow>
      <DetailRow label={t('Completed')} icon={time}>
        {order.completedAt && (
          <DateTimeText propertyId={order.propertyId} value={order.completedAt} />
        )}
      </DetailRow>
      <DetailRow label={t('Closed')} icon={time}>
        {order.closedAt && <DateTimeText propertyId={order.propertyId} value={order.closedAt} />}
      </DetailRow>
      <DetailRow label={t('Resolution')} icon={FIELD_ICONS.note}>
        {order.resolution}
      </DetailRow>
      <DetailRow label={t('Cost')} icon={FIELD_ICONS.amount}>
        {order.costAmount !== null && currency && (
          <Money amount={order.costAmount} currency={currency} />
        )}
      </DetailRow>
      <DetailRow label={t('Cost reference')} icon={FIELD_ICONS.code}>
        {order.costReference}
      </DetailRow>
    </DetailSection>
  );
};

const OrderDetailOf = ({ order }: { order: OrderRecord }) => (
  <WithActions
    actions={useDetailActions(order)}
    top={
      <RecordNotes
        subject={{ type: 'maintenance_order', id: order.id }}
        propertyId={order.propertyId}
      />
    }
  >
    <Facts order={order} />
    <Progress order={order} />
  </WithActions>
);

export const OrderDetail = ({ contentId }: TRecordSlotProps) => (
  <Loaded query={useOne(contentId)}>{(order) => <OrderDetailOf order={order} />}</Loaded>
);

export const OrderDescription = ({ contentId }: TRecordSlotProps) => {
  const { can } = useAccess();
  const query = useOne(contentId);
  const update = useMutation(orpc.maintenance.update.mutationOptions(useAfterChange()));

  return (
    <Loaded query={query}>
      {(record) => (
        <RecordDescription
          key={record.updatedAt.toString()}
          value={record.description}
          save={
            can('pms.maintenance.manage') && isActive(record)
              ? (description, onSuccess) =>
                  update.mutateAsync({ id: contentId, description }, { onSuccess })
              : undefined
          }
          reset={update.reset}
          pending={update.isPending}
          error={update.error}
          required
        />
      )}
    </Loaded>
  );
};
