import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { Payment } from '@/folios/types/folio.ts';
import type { CashPoint } from '@/folios/types/paymentForm.ts';
import { Money } from '~/components/Cells.tsx';
import { DetailRow, RowSelect } from '~/components/Panel.tsx';
import { FIELD_ICONS } from '~/lib/fieldIcons.ts';
import { useLabel } from '~/lib/format.ts';

const CashPointRow = ({ label, cashAt }: { label: string; cashAt: CashPoint }) => {
  const { t } = useTranslation('pms');

  return (
    <RowSelect
      label={label}
      icon={FIELD_ICONS.paymentMethod}
      name="cashAt"
      options={['reception', 'restaurant']}
      names={{ reception: t('Front desk'), restaurant: t('Restaurant') }}
      defaultValue={cashAt}
    />
  );
};

export const PaymentMethodRows = ({
  methods,
  cashAt,
}: {
  methods: string[];
  cashAt: CashPoint;
}) => {
  const { t } = useTranslation('pms');
  const [selected, setSelected] = useState<string>();
  const first = methods[0];

  return (
    <>
      <RowSelect
        label={t('Method')}
        icon={FIELD_ICONS.paymentMethod}
        name="method"
        options={methods}
        defaultValue={first}
        onChange={setSelected}
      />
      {(selected ?? first) === 'cash' && (
        <CashPointRow label={t('Cash received at')} cashAt={cashAt} />
      )}
    </>
  );
};

export const PaymentRows = ({
  payment,
  currency,
  refundAt,
}: {
  payment: Payment;
  currency: string;
  refundAt?: CashPoint;
}) => {
  const { t } = useTranslation('pms');
  const valueName = useLabel();

  return (
    <>
      <DetailRow label={t('Payment')} icon={FIELD_ICONS.amount}>
        <Money amount={payment.amount} currency={currency} />
        {` · ${valueName(payment.method)}`}
      </DetailRow>
      {refundAt && payment.method === 'cash' && (
        <CashPointRow label={t('Refund paid from')} cashAt={refundAt} />
      )}
    </>
  );
};
