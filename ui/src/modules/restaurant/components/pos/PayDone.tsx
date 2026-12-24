import { IconCircleCheck, IconPrinter } from '@tabler/icons-react';
import { Button } from 'erxes-ui';
import { useTranslation } from 'react-i18next';
import { useAccess } from '~/lib/access.tsx';
import { ConfirmedReceipts } from '@/folios/components/ConfirmedReceipts.tsx';
import { usePrintCheck } from '@/restaurant/hooks/usePrintCheck.ts';
import type { CheckRecord } from '@/restaurant/types.ts';
import { Due } from './PayDue.tsx';

/**
 * Paid: the change to hand back, the eBarimt of the payments just taken (one per receipt, so a
 * split shows one Print), and the bill to print. Done only closes this screen.
 */
export const DoneStage = ({
  check,
  change,
  billedFolio,
  paymentIds,
  onDone,
}: {
  check: CheckRecord;
  change: number;
  billedFolio: string | null;
  /** The payments this screen took, a QR payment's included. */
  paymentIds: string[];
  onDone: () => void;
}) => {
  const { t } = useTranslation('pms');
  const { can } = useAccess();
  const printCheck = usePrintCheck();
  const folioId = billedFolio ?? check.folioId;

  return (
    <div className="flex flex-col items-center gap-4 text-center">
      <IconCircleCheck className="size-10 text-success-text" aria-hidden />
      <p className="font-semibold">{t('Paid')}</p>
      {change > 0 && (
        <Due label={t('Change to give back')} amount={change} currency={check.currency} />
      )}
      {folioId && paymentIds.length > 0 && (
        <ConfirmedReceipts
          folioId={folioId}
          paymentIds={paymentIds}
          mayIssue={can('pms.check.pay')}
        />
      )}
      <div className="flex w-full flex-wrap justify-center gap-2">
        <Button variant="outline" onClick={() => printCheck.bill(check)}>
          <IconPrinter />
          {t('Print the bill')}
        </Button>
        <Button onClick={onDone}>{t('Done')}</Button>
      </div>
    </div>
  );
};
