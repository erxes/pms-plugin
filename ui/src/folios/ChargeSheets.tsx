import { useMutation, useQuery } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { FormInput, FormSelect, FormSheet, ReasonSheet, SaveForm } from '../components/Forms.tsx';
import { pick } from '../housekeeping/options.ts';
import type { FolioDetail } from '../lib/api.ts';
import { optional, text } from '../lib/form.ts';
import { toMinor } from '../lib/format.ts';
import { useAfterChange } from '../lib/mutate.ts';
import { orpc } from '../orpc.ts';
import type { Item } from './types.ts';

const CHARGE_KINDS = ['service', 'fee'] as const;

const ADJUST_KINDS = ['adjustment', 'discount'] as const;

interface SheetProps {
  folio: FolioDetail;
  open: boolean;
  onClose: () => void;
}

const ChargeForm = ({ folio, onClose }: Omit<SheetProps, 'open'>) => {
  const { t } = useTranslation('pms');
  const add = useMutation(orpc.folio.addCharge.mutationOptions(useAfterChange(onClose)));

  const save = (form: FormData) =>
    add.mutate({
      folioId: folio.id,
      kind: pick(CHARGE_KINDS, text(form, 'kind'), 'service'),
      description: text(form, 'description'),
      quantity: Number(text(form, 'quantity') || '1'),
      unitPrice: toMinor(text(form, 'unitPrice'), folio.currency),
      serviceDate: optional(form, 'serviceDate') ?? undefined,
    });

  return (
    <SaveForm save={save} error={add.error} pending={add.isPending} submit={t('Add charge')}>
      <FormInput label={t('Description')} name="description" required />
      <div className="grid grid-cols-2 gap-4">
        <FormSelect label={t('Kind')} name="kind" options={CHARGE_KINDS} defaultValue="service" />
        <FormInput label={t('Service date')} name="serviceDate" type="date" />
        <FormInput
          label={t('Quantity')}
          name="quantity"
          type="number"
          min={0.001}
          step="0.001"
          defaultValue={1}
          required
        />
        <FormInput
          label={`${t('Unit price')} (${folio.currency})`}
          name="unitPrice"
          type="number"
          min={0}
          step="0.01"
          required
        />
      </div>
    </SaveForm>
  );
};

export const AddChargeSheet = ({ folio, open, onClose }: SheetProps) => {
  const { t } = useTranslation('pms');

  return (
    <FormSheet open={open} onClose={onClose} title={t('Add charge')}>
      <ChargeForm folio={folio} onClose={onClose} />
    </FormSheet>
  );
};

const AdjustForm = ({ folio, onClose }: Omit<SheetProps, 'open'>) => {
  const { t } = useTranslation('pms');
  const adjust = useMutation(orpc.folio.adjust.mutationOptions(useAfterChange(onClose)));

  const save = (form: FormData) =>
    adjust.mutate({
      folioId: folio.id,
      kind: pick(ADJUST_KINDS, text(form, 'kind'), 'adjustment'),
      description: text(form, 'description'),
      amount: toMinor(text(form, 'amount'), folio.currency),
    });

  return (
    <SaveForm save={save} error={adjust.error} pending={adjust.isPending}>
      <FormSelect label={t('Kind')} name="kind" options={ADJUST_KINDS} defaultValue="adjustment" />
      <FormInput label={t('Description')} name="description" required />
      <FormInput
        label={`${t('Amount')} (${folio.currency})`}
        name="amount"
        type="number"
        step="0.01"
        required
      />
      <p className="text-xs text-muted-foreground">
        {t('adjust-hint', 'A negative adjustment lowers the balance. A discount always does.')}
      </p>
    </SaveForm>
  );
};

export const AdjustSheet = ({ folio, open, onClose }: SheetProps) => {
  const { t } = useTranslation('pms');

  return (
    <FormSheet open={open} onClose={onClose} title={t('Adjust or discount')}>
      <AdjustForm folio={folio} onClose={onClose} />
    </FormSheet>
  );
};

export const VoidSheet = ({ item, onClose }: { item: Item | null; onClose: () => void }) => {
  const { t } = useTranslation('pms');
  const voidItem = useMutation(orpc.folio.voidItem.mutationOptions(useAfterChange(onClose)));

  return (
    <ReasonSheet
      open={item !== null}
      onClose={onClose}
      title={`${t('Void')} ${item?.description ?? ''}`}
      submit={t('Void')}
      mutation={voidItem}
      onSubmit={(reason) => item && voidItem.mutate({ itemId: item.id, reason })}
    />
  );
};

const TransferForm = ({
  folio,
  item,
  onClose,
}: {
  folio: FolioDetail;
  item: Item;
  onClose: () => void;
}) => {
  const { t } = useTranslation('pms');
  const transfer = useMutation(orpc.folio.transfer.mutationOptions(useAfterChange(onClose)));

  const folios = useQuery(
    orpc.folio.list.queryOptions({
      input: { propertyId: folio.propertyId, status: 'open', limit: 200 },
    }),
  );

  const targets = (folios.data?.items ?? []).filter(
    (other) => other.id !== folio.id && other.currency === folio.currency,
  );

  const names = Object.fromEntries(
    targets.map((other) => [other.id, `${other.number} · ${other.contactName}`]),
  );

  return (
    <SaveForm
      save={(form) => transfer.mutate({ itemId: item.id, toFolioId: text(form, 'toFolioId') })}
      error={transfer.error}
      pending={transfer.isPending}
      submit={t('Move')}
    >
      <p className="text-sm">{item.description}</p>
      <FormSelect
        label={t('To folio')}
        name="toFolioId"
        options={targets.map((other) => other.id)}
        names={names}
        required
      />
    </SaveForm>
  );
};

export const TransferSheet = ({
  folio,
  item,
  onClose,
}: {
  folio: FolioDetail;
  item: Item | null;
  onClose: () => void;
}) => {
  const { t } = useTranslation('pms');

  return (
    <FormSheet open={item !== null} onClose={onClose} title={t('Move to another folio')}>
      {item && <TransferForm folio={folio} item={item} onClose={onClose} />}
    </FormSheet>
  );
};
