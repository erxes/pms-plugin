import { useMutation } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { FormInput, FormSelect, ReasonSheet } from '../components/Forms.tsx';
import type { Room } from '../lib/api.ts';
import { optional, text } from '../lib/form.ts';
import { isoDay } from '../lib/format.ts';
import { useAfterChange } from '../lib/mutate.ts';
import { orpc } from '../orpc.ts';

const KINDS = ['out_of_order', 'out_of_service'] as const;

export const BlockSheet = ({
  room,
  open,
  onClose,
}: {
  room?: Room;
  open: boolean;
  onClose: () => void;
}) => {
  const { t } = useTranslation('pms');
  const block = useMutation(orpc.room.block.mutationOptions(useAfterChange(onClose)));

  const save = (reason: string, form: FormData) => {
    if (!room) return;

    block.mutate({
      roomId: room.id,
      kind: KINDS.find((kind) => kind === text(form, 'kind')) ?? 'out_of_order',
      fromDate: text(form, 'fromDate') || undefined,
      toDate: optional(form, 'toDate'),
      reason,
    });
  };

  return (
    <ReasonSheet
      open={open}
      onClose={onClose}
      title={t('Take room {{number}} out', { number: room?.number ?? '' })}
      submit={t('Take out')}
      mutation={block}
      onSubmit={save}
    >
      <FormSelect
        label={t('Kind')}
        name="kind"
        options={KINDS}
        names={{ out_of_order: t('Out of order'), out_of_service: t('Out of service') }}
        defaultValue="out_of_order"
      />
      <div className="grid grid-cols-2 gap-4">
        <FormInput label={t('From')} name="fromDate" type="date" required defaultValue={isoDay()} />
        <FormInput label={t('Until (empty: until released)')} name="toDate" type="date" />
      </div>
    </ReasonSheet>
  );
};
