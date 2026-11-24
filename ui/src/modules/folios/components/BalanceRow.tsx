import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { Money } from '~/components/Cells.tsx';
import { DetailRow } from '~/components/Panel.tsx';
import { FIELD_ICONS } from '~/lib/fieldIcons.ts';

/** A folio's balance. Below zero the guest paid more than the charges: it reads as overpaid. */
export const BalanceRow = ({
  balance,
  currency,
  label,
  children,
}: {
  balance: number;
  currency: string;
  label?: string;
  children?: ReactNode;
}) => {
  const { t } = useTranslation('pms');

  return (
    <DetailRow
      label={balance < 0 ? t('Overpaid') : (label ?? t('Balance'))}
      icon={FIELD_ICONS.amount}
    >
      <span className="font-semibold tabular-nums">
        <Money amount={Math.abs(balance)} currency={currency} />
      </span>
      {children}
    </DetailRow>
  );
};
