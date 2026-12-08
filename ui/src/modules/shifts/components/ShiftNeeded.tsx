import { ORPCError } from '@orpc/client';
import { IconCashRegister } from '@tabler/icons-react';
import { Button, useOpenRecord } from 'erxes-ui';
import { useTranslation } from 'react-i18next';
import { RECORDS } from '~/lib/records.ts';

/**
 * Under a refused payment: when the member holds no shift here, opens one. The refusal itself
 * ("Open a shift on a cash drawer first") shows above it.
 */
export const ShiftNeeded = ({ error, propertyId }: { error: unknown; propertyId: string }) => {
  const { t } = useTranslation('pms');
  const { openNew } = useOpenRecord();

  if (!(error instanceof ORPCError) || error.code !== 'NO_SHIFT') return null;

  return (
    <Button
      type="button"
      variant="outline"
      size="sm"
      className="self-start"
      onClick={() => openNew(RECORDS.shift.type, { propertyId })}
    >
      <IconCashRegister />
      {t('Open shift')}
    </Button>
  );
};
