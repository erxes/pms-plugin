import { foreignLeft } from '@pms/api/foreign-cash';
import { RowAmount } from '~/components/AmountRow.tsx';
import { useMutation } from '@tanstack/react-query';
import { fromAmountInput, toAmountInput } from 'erxes-ui';
import { useTranslation } from 'react-i18next';
import { Money } from '~/components/Cells.tsx';
import { ApprovalNeeded, useAttempt } from '@/approvals/components/ApprovalNeeded.tsx';
import { DetailRow, PanelForm, RowSelect, RowSwitch } from '~/components/Panel.tsx';
import { FIELD_ICONS } from '~/lib/fieldIcons.ts';
import { checked, pick, text } from '~/lib/form.ts';
import { useLabel } from '~/lib/format.ts';
import { useAfterSave } from '~/lib/mutate.ts';
import { RECORDED_METHODS } from '~/lib/settings.ts';
import { orpc } from '~/orpc.ts';
import { ReasonRow } from './ChargeForms.tsx';
import type { Payment } from '@/folios/types/folio.ts';
import type { FormProps } from '@/folios/types/paymentForm.ts';
import { amountOf } from '@/folios/utils/paymentValues.ts';
import { ShiftNeeded } from '@/shifts/components/ShiftNeeded.tsx';

const PaymentRow = ({ payment, currency }: { payment: Payment; currency: string }) => {
  const { t } = useTranslation('pms');
  const valueName = useLabel();

  return (
    <DetailRow label={t('Payment')} icon={FIELD_ICONS.amount}>
      <Money amount={payment.amount} currency={currency} />
      {` · ${valueName(payment.method)}`}
    </DetailRow>
  );
};

export const RemovePaymentForm = ({
  payment,
  folio,
  done,
}: {
  payment: Payment;
  folio: FormProps['folio'];
  done: () => void;
}) => {
  const { currency } = folio;
  const { t } = useTranslation('pms');
  const remove = useMutation(orpc.payment.cancelRecorded.mutationOptions(useAfterSave(done)));

  return (
    <PanelForm
      save={(form) => remove.mutate({ paymentId: payment.id, reason: text(form, 'reason') })}
      onCancel={done}
      pending={remove.isPending}
      error={remove.error}
      submit={t('Remove')}
    >
      <PaymentRow payment={payment} currency={currency} />
      <ReasonRow />
      <ShiftNeeded error={remove.error} propertyId={folio.propertyId} />
    </PanelForm>
  );
};

/** How money taken at the desk went back: the way it came unless the desk says otherwise. */
const PaidBackBy = ({ method }: { method: (typeof RECORDED_METHODS)[number] }) => {
  const { t } = useTranslation('pms');

  return (
    <RowSelect
      label={t('Paid back by')}
      icon={FIELD_ICONS.paymentMethod}
      name="method"
      options={RECORDED_METHODS}
      defaultValue={method}
      required
    />
  );
};

const refundValues = (payment: Payment, folio: FormProps['folio']) => {
  // Foreign cash goes back in its own currency, as cash, at the rate it was taken.
  const foreign = payment.currency && payment.foreignAmount !== null ? payment : undefined;
  const currency = foreign?.currency ?? folio.currency;
  // Money taken at the desk goes back at the desk: the refund is recorded, not sent anywhere.
  const recorded = payment.method !== 'invoice';

  const left = foreign ? foreignLeft(foreign) : payment.paidAmount - payment.refundedAmount;

  // A guest who overpaid is offered what they are owed, else what the payment still holds.
  const owed = -folio.totals.balance;
  const offered = recorded && !foreign && owed > 0 ? Math.min(left, owed) : left;
  const paidBy = pick(RECORDED_METHODS, payment.method, 'cash');

  return { recorded, currency, foreign, left, offered, paidBy };
};

type RefundProps = { payment: Payment; folio: FormProps['folio']; done: () => void };

export const RefundForm = ({ payment, folio, done }: RefundProps) => {
  const { t } = useTranslation('pms');
  const afterSave = useAfterSave(done);
  const refund = useMutation(orpc.payment.refund.mutationOptions(afterSave));
  const refundRecorded = useMutation(orpc.payment.refundRecorded.mutationOptions(afterSave));
  const { recorded, currency, foreign, left, offered, paidBy } = refundValues(payment, folio);
  const saving = recorded ? refundRecorded : refund;
  const { attempt, tried } = useAttempt();

  const save = (form: FormData) => {
    const reason = text(form, 'reason');

    if (!recorded) {
      const call = {
        paymentId: payment.id,
        amount: amountOf(form, currency),
        manual: checked(form, 'manual'),
      };

      tried({ type: 'payment.gatewayRefund', ...call }, reason);
      refund.mutate({ ...call, reason });

      return;
    }

    const call = {
      paymentId: payment.id,
      amount: fromAmountInput(text(form, 'amount'), currency),
      method: foreign ? 'cash' : pick(RECORDED_METHODS, text(form, 'method'), paidBy),
    };

    tried({ type: 'payment.refund', ...call }, reason);
    refundRecorded.mutate({ ...call, reason });
  };

  return (
    <PanelForm
      save={save}
      onCancel={done}
      pending={saving.isPending}
      error={saving.error}
      submit={t('Refund')}
    >
      <PaymentRow payment={payment} currency={folio.currency} />
      <RowAmount
        label={t('Amount')}
        currency={currency}
        range="positive"
        name="amount"
        required={recorded}
        max={toAmountInput(left, currency)}
        defaultValue={toAmountInput(offered, currency)}
        hint={
          recorded
            ? t(
                'recorded-refund-hint',
                'Return cash only after the refund succeeds. If approval is required, the approving cashier pays from their drawer.',
              )
            : undefined
        }
      />
      {recorded && !foreign && <PaidBackBy method={paidBy} />}
      {!recorded && (
        <RowSwitch
          label={t('Refunded by hand')}
          hint={t('manual-refund-hint', 'The money went back outside the payment gateway')}
          icon={FIELD_ICONS.paymentMethod}
          name="manual"
        />
      )}
      <ReasonRow />
      <ShiftNeeded error={saving.error} propertyId={folio.propertyId} />
      <ApprovalNeeded
        error={saving.error}
        attempt={attempt}
        propertyId={folio.propertyId}
        done={done}
      />
    </PanelForm>
  );
};
