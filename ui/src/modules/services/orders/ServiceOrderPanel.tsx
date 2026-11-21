import { IconCheck, IconHandStop, IconX } from '@tabler/icons-react';
import { useMutation } from '@tanstack/react-query';
import { type TRecordSlotProps, useConfirm, useOpenRecord } from 'erxes-ui';
import { useTranslation } from 'react-i18next';
import { DateTimeText, GuestName, Money, RowButton } from '~/components/Cells.tsx';
import { MemberName } from '~/components/MemberField.tsx';
import { type DetailAction, WithActions } from '~/components/Actions.tsx';
import {
  DetailRow,
  DetailSection,
  Loaded,
  PanelForm,
  PanelTitle,
  RowTextarea,
} from '~/components/Panel.tsx';
import { useAccess } from '~/lib/access.tsx';
import { useConfirmLabels } from '~/lib/confirm.ts';
import { FIELD_ICONS } from '~/lib/fieldIcons.ts';
import { text } from '~/lib/form.ts';
import { useLabel } from '~/lib/format.ts';
import { useAfterChange, useAfterSave } from '~/lib/mutate.ts';
import { RECORDS } from '~/lib/records.ts';
import { orpc } from '~/orpc.ts';
import { isOpen, orderName, type ServiceOrderRecord, useServiceOrder } from './serviceOrder.ts';
import { useDurationText } from '@/services/ServiceHours.tsx';

interface Props {
  order: ServiceOrderRecord;
}

export const ServiceOrderTitle = ({ contentId }: TRecordSlotProps) => {
  const order = useServiceOrder(contentId);

  return (
    <PanelTitle loading={order.isPending} error={order.error} status={order.data?.status}>
      {order.data && orderName(order.data)}
    </PanelTitle>
  );
};

const CancelForm = ({ order, done }: Props & { done: () => void }) => {
  const { t } = useTranslation('pms');
  const cancel = useMutation(orpc.serviceOrder.cancel.mutationOptions(useAfterSave(done)));

  return (
    <PanelForm
      save={(form) => cancel.mutate({ id: order.id, reason: text(form, 'reason') })}
      onCancel={done}
      pending={cancel.isPending}
      error={cancel.error}
      submit={t('Cancel service order')}
    >
      <RowTextarea label={t('Reason')} icon={FIELD_ICONS.note} name="reason" required rows={3} />
    </PanelForm>
  );
};

const useDetailActions = (order: ServiceOrderRecord): DetailAction[] => {
  const { t } = useTranslation('pms');
  const { can } = useAccess();
  const { confirm } = useConfirm();
  const confirmLabels = useConfirmLabels();
  const after = useAfterChange();
  const accept = useMutation(orpc.serviceOrder.accept.mutationOptions(after));
  const complete = useMutation(orpc.serviceOrder.complete.mutationOptions(after));
  const work = isOpen(order) && can('pms.service.work');

  return [
    {
      key: 'accept',
      label: t('Accept'),
      icon: IconHandStop,
      hidden: !work || order.status !== 'requested',
      run: () => accept.mutate({ id: order.id }),
    },
    {
      key: 'complete',
      label: t('Mark done'),
      icon: IconCheck,
      hidden: !work,
      run: () =>
        void confirm({
          message: t('Mark this done and charge it to the guest’s folio?'),
          options: confirmLabels,
        }).then(() => complete.mutate({ id: order.id })),
    },
    {
      key: 'cancel',
      destructive: true,
      label: t('Cancel service order'),
      icon: IconX,
      hidden: !work,
      form: (done) => <CancelForm order={order} done={done} />,
    },
  ];
};

const Facts = ({ order }: Props) => {
  const { t } = useTranslation('pms');
  const { open } = useOpenRecord();
  const { can } = useAccess();
  const valueName = useLabel();
  const duration = useDurationText();

  return (
    <DetailSection title={t('Service order')}>
      <DetailRow label={t('Service')} icon={FIELD_ICONS.name}>
        {order.name}
      </DetailRow>
      <DetailRow label={t('Quantity')} icon={FIELD_ICONS.number}>
        {order.quantity}
      </DetailRow>
      <DetailRow label={t('Unit price')} icon={FIELD_ICONS.amount}>
        <Money amount={order.unitPrice} currency={order.currency} />
      </DetailRow>
      <DetailRow label={t('Amount')} icon={FIELD_ICONS.amount}>
        <Money amount={order.quantity * order.unitPrice} currency={order.currency} />
      </DetailRow>
      {order.chargedAmount !== null && (
        <DetailRow label={t('Charged to the folio')} icon={FIELD_ICONS.folio}>
          <Money amount={order.chargedAmount} currency={order.currency} />
        </DetailRow>
      )}
      <DetailRow label={t('Requested start')} icon={FIELD_ICONS.time}>
        <DateTimeText value={order.wantedAt} timezone={order.timezone} />
      </DetailRow>
      <DetailRow label={t('Duration')} icon={FIELD_ICONS.time}>
        {duration(order.durationMinutes)}
      </DetailRow>
      {order.wantedAt && order.durationMinutes && (
        <DetailRow label={t('Expected end')} icon={FIELD_ICONS.time}>
          <DateTimeText
            value={new Date(order.wantedAt.getTime() + order.durationMinutes * 60_000)}
            timezone={order.timezone}
          />
        </DetailRow>
      )}
      <DetailRow label={t('Note')} icon={FIELD_ICONS.note}>
        {order.note}
      </DetailRow>
      <DetailRow label={t('Reservation')} icon={FIELD_ICONS.reservation}>
        {can('pms.reservation.view') ? (
          <RowButton
            onClick={() =>
              open({ contentType: RECORDS.reservation.type, contentId: order.reservationId })
            }
          >
            {order.reservationNumber}
          </RowButton>
        ) : (
          order.reservationNumber
        )}
      </DetailRow>
      <DetailRow label={t('Guest')} icon={FIELD_ICONS.customer}>
        <GuestName name={order.guestName} />
      </DetailRow>
      <DetailRow label={t('Room')} icon={FIELD_ICONS.room}>
        {order.roomNumber}
      </DetailRow>
      <DetailRow label={t('Property')} icon={FIELD_ICONS.property}>
        {order.propertyName}
      </DetailRow>
      <DetailRow label={t('Ordered by')} icon={FIELD_ICONS.type}>
        {valueName(order.channel)}
      </DetailRow>
    </DetailSection>
  );
};

const Progress = ({ order }: Props) => {
  const { t } = useTranslation('pms');
  const time = FIELD_ICONS.time;

  return (
    <DetailSection title={t('Progress')}>
      <DetailRow label={t('Ordered')} icon={time}>
        <DateTimeText propertyId={order.propertyId} value={order.createdAt} />
      </DetailRow>
      <DetailRow label={t('Assignee')} icon={FIELD_ICONS.member}>
        <MemberName id={order.assigneeId} />
      </DetailRow>
      <DetailRow label={t('Accepted')} icon={time}>
        {order.acceptedAt && (
          <DateTimeText propertyId={order.propertyId} value={order.acceptedAt} />
        )}
      </DetailRow>
      <DetailRow label={t('Done')} icon={time}>
        {order.doneAt && <DateTimeText propertyId={order.propertyId} value={order.doneAt} />}
      </DetailRow>
      {order.status === 'cancelled' && (
        <>
          <DetailRow label={t('Cancelled')} icon={time}>
            {order.cancelledAt && (
              <DateTimeText propertyId={order.propertyId} value={order.cancelledAt} />
            )}
          </DetailRow>
          <DetailRow label={t('Reason')} icon={FIELD_ICONS.note}>
            {order.cancelReason}
          </DetailRow>
        </>
      )}
    </DetailSection>
  );
};

const DetailOf = ({ order }: Props) => (
  <WithActions actions={useDetailActions(order)}>
    <Facts order={order} />
    <Progress order={order} />
  </WithActions>
);

export const ServiceOrderDetail = ({ contentId }: TRecordSlotProps) => (
  <Loaded query={useServiceOrder(contentId)}>{(order) => <DetailOf order={order} />}</Loaded>
);
