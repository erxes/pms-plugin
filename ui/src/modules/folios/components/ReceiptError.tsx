import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';
import { useAccess } from '~/lib/access.tsx';
import { receiptErrorCopy, receiptErrorOf } from '@/folios/utils/receiptErrors.ts';

/**
 * Why a receipt needs another try, in the member's language, with what they can do about it:
 * with no config on, the way to the settings that pick one. Core's own words, often English,
 * follow it as they came, so nothing core said is lost.
 */
export const ReceiptErrorText = ({
  error,
  mayIssue,
  unconfirmed = false,
}: {
  error: string | null;
  /** The member may send the receipt again, so the advice says how. */
  mayIssue: boolean;
  /** Core holds the receipt as unconfirmed rather than refused. */
  unconfirmed?: boolean;
}) => {
  const { t } = useTranslation('pms');
  const { can } = useAccess();
  const said = receiptErrorOf(error, unconfirmed);
  const { key, defaultValue } = receiptErrorCopy(said, mayIssue);
  const reason = 'reason' in said ? said.reason : undefined;

  return (
    <>
      {t(key, defaultValue)}
      {said.kind === 'no-config' && can('pms.settings.manage') && (
        <Link to="/pms/settings/payments" className="text-primary-text underline">
          {t('ebarimt-settings-link', 'Open the payment settings')}
        </Link>
      )}
      {reason && (
        <span className="text-muted-foreground">
          {t('ebarimt-reason', 'The tax service said:')} <q>{reason}</q>
        </span>
      )}
    </>
  );
};
