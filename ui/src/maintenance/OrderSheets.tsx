import { useMutation } from '@tanstack/react-query';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import {
  FormInput,
  FormSelect,
  FormSheet,
  FormSwitch,
  FormTextarea,
  ReasonSheet,
  SaveForm,
} from '../components/Forms.tsx';
import { RoomPicker, roomOf } from '../frontdesk/RoomPicker.tsx';
import { MemberField } from '../housekeeping/MemberField.tsx';
import { CATEGORIES, pick, PRIORITIES } from '../housekeeping/options.ts';
import type { Order } from '../lib/api.ts';
import { checked, optional, text } from '../lib/form.ts';
import { toMinor } from '../lib/format.ts';
import { useAfterChange } from '../lib/mutate.ts';
import { orpc } from '../orpc.ts';

const fieldsOf = (form: FormData) => ({
  asset: text(form, 'asset'),
  category: pick(CATEGORIES, text(form, 'category'), 'other'),
  description: text(form, 'description'),
  priority: pick(PRIORITIES, text(form, 'priority'), 'normal'),
  plannedStart: optional(form, 'plannedStart'),
  plannedEnd: optional(form, 'plannedEnd'),
});

const Fields = ({ order }: { order?: Order }) => {
  const { t } = useTranslation('pms');

  return (
    <>
      <FormTextarea
        label={t('Description')}
        name="description"
        required
        rows={3}
        defaultValue={order?.description}
      />
      <div className="grid grid-cols-2 gap-4">
        <FormSelect
          label={t('Category')}
          name="category"
          options={CATEGORIES}
          defaultValue={order?.category ?? 'other'}
        />
        <FormSelect
          label={t('Priority')}
          name="priority"
          options={PRIORITIES}
          defaultValue={order?.priority ?? 'normal'}
        />
        <FormInput
          label={t('Planned start')}
          name="plannedStart"
          type="date"
          defaultValue={order?.plannedStart ?? ''}
        />
        <FormInput
          label={t('Planned end')}
          name="plannedEnd"
          type="date"
          defaultValue={order?.plannedEnd ?? ''}
        />
      </div>
      <FormInput label={t('Asset')} name="asset" defaultValue={order?.asset} />
    </>
  );
};

const OrderForm = ({
  propertyId,
  order,
  onClose,
}: {
  propertyId: string;
  order?: Order;
  onClose: () => void;
}) => {
  const { t } = useTranslation('pms');
  const [assigneeId, setAssigneeId] = useState(order?.assigneeId ?? null);
  const after = useAfterChange(onClose);
  const create = useMutation(orpc.maintenance.create.mutationOptions(after));
  const update = useMutation(orpc.maintenance.update.mutationOptions(after));
  const { error, isPending } = order ? update : create;

  const save = (form: FormData) => {
    if (order) update.mutate({ id: order.id, assigneeId, ...fieldsOf(form) });
    else {
      create.mutate({
        propertyId,
        roomId: roomOf(form),
        assigneeId,
        outOfOrder: checked(form, 'outOfOrder'),
        ...fieldsOf(form),
      });
    }
  };

  return (
    <SaveForm save={save} error={error} pending={isPending}>
      {!order && <RoomPicker label={t('Room')} propertyId={propertyId} noneLabel={t('No room')} />}
      <Fields order={order} />
      <MemberField label={t('Assignee')} value={assigneeId} onChange={setAssigneeId} />
      {!order && <FormSwitch label={t('Take the room out of order')} name="outOfOrder" />}
    </SaveForm>
  );
};

export const OrderSheet = ({
  propertyId,
  order,
  open,
  onClose,
}: {
  propertyId: string;
  order?: Order;
  open: boolean;
  onClose: () => void;
}) => {
  const { t } = useTranslation('pms');

  return (
    <FormSheet open={open} onClose={onClose} title={order?.number ?? t('New order')}>
      <OrderForm key={order?.id ?? 'new'} propertyId={propertyId} order={order} onClose={onClose} />
    </FormSheet>
  );
};

const CompleteForm = ({
  currency,
  order,
  onClose,
}: {
  currency: string;
  order: Order;
  onClose: () => void;
}) => {
  const { t } = useTranslation('pms');
  const complete = useMutation(orpc.maintenance.complete.mutationOptions(useAfterChange(onClose)));

  const save = (form: FormData) => {
    const cost = text(form, 'cost');

    complete.mutate({
      id: order.id,
      resolution: text(form, 'resolution'),
      costAmount: cost ? toMinor(cost, currency) : null,
      costReference: text(form, 'costReference'),
    });
  };

  return (
    <SaveForm
      save={save}
      error={complete.error}
      pending={complete.isPending}
      submit={t('Complete')}
    >
      <FormTextarea label={t('What was done')} name="resolution" rows={3} />
      <div className="grid grid-cols-2 gap-4">
        <FormInput
          label={`${t('Cost')} (${currency})`}
          name="cost"
          type="number"
          min={0}
          step="0.01"
        />
        <FormInput label={t('Cost reference')} name="costReference" />
      </div>
    </SaveForm>
  );
};

export const CompleteSheet = ({
  currency,
  order,
  onClose,
}: {
  currency: string;
  order: Order | null;
  onClose: () => void;
}) => {
  const { t } = useTranslation('pms');

  return (
    <FormSheet open={order !== null} onClose={onClose} title={t('Complete order')}>
      {order && <CompleteForm currency={currency} order={order} onClose={onClose} />}
    </FormSheet>
  );
};

export const CancelOrderSheet = ({
  order,
  onClose,
}: {
  order: Order | null;
  onClose: () => void;
}) => {
  const { t } = useTranslation('pms');
  const cancel = useMutation(orpc.maintenance.cancel.mutationOptions(useAfterChange(onClose)));

  return (
    <ReasonSheet
      open={order !== null}
      onClose={onClose}
      title={t('Cancel order')}
      submit={t('Cancel order')}
      mutation={cancel}
      onSubmit={(reason) => order && cancel.mutate({ id: order.id, reason })}
    />
  );
};
