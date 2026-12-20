import { IconAlertTriangle } from '@tabler/icons-react';
import { Alert } from 'erxes-ui';
import { useTranslation } from 'react-i18next';
import { useAccess } from '~/lib/access.tsx';
import { useMoneyText } from '~/lib/money.ts';

/**
 * Says before check-out that money is still due and what the member can do about it: take the
 * payment, or, where the property or the member's role allows it, check out leaving the balance.
 */
export const BalanceDueNotice = ({
  owed,
  currency,
  settle,
  group = false,
}: {
  owed: number;
  currency: string;
  settle: boolean;
  group?: boolean;
}) => {
  const { t } = useTranslation('pms');
  const { can } = useAccess();
  const money = useMoneyText();

  if (owed <= 0) return null;

  const amount = money(owed, currency);

  const next = !settle
    ? t('balance-due-later', 'Checking out leaves it on the folio to pay later.')
    : can('pms.folio.close')
      ? t('balance-due-pay-or-leave', 'Take the payment, or turn on Leave balance to check out.')
      : t('balance-due-pay', 'Take the payment before checking out.');

  return (
    <Alert variant="warning" className="my-1 w-auto">
      <IconAlertTriangle />
      <Alert.Title>
        {group
          ? t('group-balance-due-title', 'The group owes {{amount}}', { amount })
          : t('balance-due-title', 'The guest owes {{amount}}', { amount })}
      </Alert.Title>
      <Alert.Description>{next}</Alert.Description>
    </Alert>
  );
};
