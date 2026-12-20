import { RowAmount } from '~/components/AmountRow.tsx';
import { useMutation, useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { RowDate } from '~/components/DateRows.tsx';
import { ApprovalNeeded, useAttempt } from '@/approvals/components/ApprovalNeeded.tsx';
import { DetailRow, PanelForm, RowInput, RowSelect, RowTextarea } from '~/components/Panel.tsx';
import type { FolioDetail } from '~/lib/api.ts';
import { FIELD_ICONS } from '~/lib/fieldIcons.ts';
import { pick, optional, text } from '~/lib/form.ts';
import { fromAmountInput } from 'erxes-ui';
import { amountInput } from '~/lib/money.ts';
import { useAfterSave } from '~/lib/mutate.ts';
import { orpc } from '~/orpc.ts';
import { useChargeName } from '@/folios/hooks/useChargeName.ts';
import { useFolioName } from './StayFolios.tsx';
import { transferTargets } from '@/folios/utils/transferTargets.ts';
import { ProductField } from '@/folios/ProductField.tsx';
import type { ProductPick } from '@/folios/types/productPicker.ts';
import type { Item } from '@/folios/types/folio.ts';
import { CHARGE_KINDS, ADJUST_KINDS } from '@/folios/constants/chargeKinds.ts';

interface FormProps {
  folio: FolioDetail;
  done: () => void;
}

const useRoomProducts = (propertyId: string) => {
  const roomTypes = useQuery(orpc.roomType.list.queryOptions({ input: { propertyId } }));

  return (roomTypes.data?.items ?? []).flatMap((type) => type.productId ?? []);
};

/** The outlet a goods charge takes its stock from: the minibar, a bar. */
const StockOutletRow = ({ propertyId }: { propertyId: string }) => {
  const { t } = useTranslation('pms');
  const outlets = useQuery(orpc.outlet.list.queryOptions({ input: { propertyId, active: true } }));
  const rows = outlets.data ?? [];

  return (
    <RowSelect
      label={t('Taken from')}
      icon={FIELD_ICONS.address}
      name="outletId"
      options={rows.map((outlet) => outlet.id)}
      names={Object.fromEntries(rows.map((outlet) => [outlet.id, outlet.name]))}
      loading={outlets.isPending}
      placeholder={t('Pick an outlet')}
      hint={t('stock-outlet-hint', 'Goods leave this outlet’s stock in erxes.')}
      required
    />
  );
};

export const AddChargeForm = ({ folio, done }: FormProps) => {
  const { t } = useTranslation('pms');
  const add = useMutation(orpc.folio.addCharge.mutationOptions(useAfterSave(done)));
  const [kind, setKind] = useState<(typeof CHARGE_KINDS)[number]>('service');
  const [product, setProduct] = useState<ProductPick | null>(null);
  const listed = product?.currency === folio.currency ? product.price : null;
  const rooms = useRoomProducts(folio.propertyId);
  const goods = kind === 'service' && product?.kind === 'goods';

  const save = (form: FormData) => {
    const price = text(form, 'unitPrice');

    add.mutate({
      folioId: folio.id,
      kind,
      productId: kind === 'service' ? (product?.id ?? null) : null,
      outletId: goods ? optional(form, 'outletId') : null,
      description: kind === 'service' ? undefined : text(form, 'description'),
      quantity: Number(text(form, 'quantity') || '1'),
      unitPrice: price ? fromAmountInput(price, folio.currency) : undefined,
      serviceDate: optional(form, 'serviceDate') ?? undefined,
    });
  };

  return (
    <PanelForm
      save={save}
      onCancel={done}
      pending={add.isPending}
      error={add.error}
      submit={t('Add charge')}
    >
      <RowSelect
        label={t('Kind')}
        icon={FIELD_ICONS.type}
        name="kind"
        options={CHARGE_KINDS}
        defaultValue="service"
        onChange={(value) => setKind(pick(CHARGE_KINDS, value, 'service'))}
      />
      {kind === 'service' ? (
        <ProductField
          label={t('Product')}
          icon={FIELD_ICONS.category}
          value={product}
          hidden={rooms}
          onChange={setProduct}
        />
      ) : (
        <RowInput
          label={t('Description')}
          icon={FIELD_ICONS.description}
          name="description"
          required
        />
      )}
      {goods && <StockOutletRow propertyId={folio.propertyId} />}
      <RowInput
        label={t('Quantity')}
        icon={FIELD_ICONS.number}
        name="quantity"
        type="number"
        min={0.001}
        step="0.001"
        defaultValue={1}
        required
      />
      <RowAmount
        key={`${kind}-${product?.id ?? ''}`}
        label={t('Unit price')}
        currency={folio.currency}
        name="unitPrice"
        defaultValue={listed === null ? undefined : amountInput(listed, folio.currency)}
        required={kind !== 'service' || listed === null}
      />
      <RowDate label={t('Service date')} icon={FIELD_ICONS.date} name="serviceDate" />
    </PanelForm>
  );
};

export const AdjustForm = ({ folio, done }: FormProps) => {
  const { t } = useTranslation('pms');
  const adjust = useMutation(orpc.folio.adjust.mutationOptions(useAfterSave(done)));
  const [nothing, setNothing] = useState(false);
  const { attempt, tried } = useAttempt();

  const save = (form: FormData) => {
    const amount = fromAmountInput(text(form, 'amount'), folio.currency);

    setNothing(amount === 0);

    if (amount === 0) return;

    const call = {
      folioId: folio.id,
      kind: pick(ADJUST_KINDS, text(form, 'kind'), 'adjustment'),
      description: text(form, 'description'),
      amount,
    };

    tried(
      {
        type: 'folio.adjust',
        ...call,
        amount: call.kind === 'discount' ? -Math.abs(call.amount) : call.amount,
      },
      call.description,
    );

    return adjust.mutateAsync(call);
  };

  const zero = { message: t('adjust-zero', 'Enter an amount other than 0') };

  return (
    <PanelForm
      save={save}
      onCancel={done}
      pending={adjust.isPending}
      error={nothing ? zero : adjust.error}
    >
      <RowSelect
        label={t('Kind')}
        icon={FIELD_ICONS.type}
        name="kind"
        options={ADJUST_KINDS}
        defaultValue="adjustment"
      />
      <RowInput
        label={t('Description')}
        icon={FIELD_ICONS.description}
        name="description"
        required
      />
      <RowAmount
        label={t('Amount')}
        currency={folio.currency}
        range="signed"
        name="amount"
        required
        hint={t('adjust-hint', 'A negative adjustment lowers the balance. A discount always does.')}
      />
      <ApprovalNeeded
        error={adjust.error}
        attempt={attempt}
        propertyId={folio.propertyId}
        done={done}
      />
    </PanelForm>
  );
};

export const ReasonRow = () => {
  const { t } = useTranslation('pms');

  return (
    <RowTextarea label={t('Reason')} icon={FIELD_ICONS.note} name="reason" required rows={3} />
  );
};

export const VoidForm = ({
  item,
  propertyId,
  done,
}: {
  item: Item;
  propertyId: string;
  done: () => void;
}) => {
  const { t } = useTranslation('pms');
  const chargeName = useChargeName();
  const voidItem = useMutation(orpc.folio.voidItem.mutationOptions(useAfterSave(done)));
  const { attempt, tried } = useAttempt();

  const save = (form: FormData) => {
    const reason = text(form, 'reason');

    tried({ type: 'charge.void', itemId: item.id }, reason);
    voidItem.mutate({ itemId: item.id, reason });
  };

  return (
    <PanelForm
      save={save}
      onCancel={done}
      pending={voidItem.isPending}
      error={voidItem.error}
      submit={t('Void')}
    >
      <DetailRow label={t('Charge')} icon={FIELD_ICONS.description}>
        {chargeName(item)}
      </DetailRow>
      <ReasonRow />
      <ApprovalNeeded
        error={voidItem.error}
        attempt={attempt}
        propertyId={propertyId}
        done={done}
      />
    </PanelForm>
  );
};

export const MoveForm = ({ folio, item, done }: FormProps & { item: Item }) => {
  const { t } = useTranslation('pms');
  const chargeName = useChargeName();
  const folioName = useFolioName();
  const transfer = useMutation(orpc.folio.transfer.mutationOptions(useAfterSave(done)));

  const folios = useQuery(
    orpc.folio.list.queryOptions({
      input: { propertyId: folio.propertyId, status: 'open', limit: 200 },
    }),
  );

  const targets = transferTargets(folio, folios.data?.items ?? [], {
    stayName: folioName,
    room: (number) => t('Room {{number}}', { number }),
    master: t('Master folio'),
    walkIn: t('Walk-in'),
  });

  // The stay's own folio leads when there is one; another guest's is never picked for the desk.
  const stayTarget = targets.find(([id]) => folio.stayFolios.some((other) => other.id === id));

  return (
    <PanelForm
      save={(form) => {
        const amount = text(form, 'amount');

        transfer.mutate({
          expectedAmount: item.amount,
          itemId: item.id,
          toFolioId: text(form, 'toFolioId'),
          amount: amount ? fromAmountInput(amount, folio.currency) : undefined,
        });
      }}
      onCancel={done}
      pending={transfer.isPending}
      error={transfer.error ?? folios.error}
      submit={t('Move')}
    >
      <DetailRow label={t('Charge')} icon={FIELD_ICONS.description}>
        {chargeName(item)}
      </DetailRow>
      <RowSelect
        label={t('To folio')}
        icon={FIELD_ICONS.folio}
        name="toFolioId"
        options={targets.map(([id]) => id)}
        names={Object.fromEntries(targets)}
        defaultValue={stayTarget?.[0]}
        loading={folios.isPending}
        required
      />
      <RowAmount
        label={t('Amount')}
        currency={folio.currency}
        range="positive"
        name="amount"
        placeholder={amountInput(item.amount, folio.currency)}
        hint={t('move-amount-hint', 'Leave empty to move the whole charge')}
      />
    </PanelForm>
  );
};
