import { IconCircleCheck, IconPrinter } from '@tabler/icons-react';
import { useQuery } from '@tanstack/react-query';
import { Button } from 'erxes-ui';
import { useTranslation } from 'react-i18next';
import { ErrorText } from '~/components/Page.tsx';
import { orpc } from '~/orpc.ts';
import { useReceiptPrint } from '@/folios/components/FolioReceipts.tsx';
import { inForce } from '@/folios/utils/receiptValues.ts';
import { usePrintCheck } from '@/restaurant/hooks/usePrintCheck.ts';
import type { CheckRecord } from '@/restaurant/types.ts';
import { Due } from './PayDue.tsx';

/** Paid: the change to hand back, and the receipt or the bill to print. */
export const DoneStage = ({
  check,
  change,
  billedFolio,
  onDone,
}: {
  check: CheckRecord;
  change: number;
  billedFolio: string | null;
  onDone: () => void;
}) => {
  const { t } = useTranslation('pms');
  const printCheck = usePrintCheck();
  const printReceipt = useReceiptPrint();
  const folioId = (billedFolio ?? check.folioId) || '';

  const receipts = useQuery(
    orpc.receipt.list.queryOptions({ input: { folioId }, enabled: Boolean(folioId) }),
  );

  const receipt = receipts.data?.find(inForce);
  const failure = receipts.data?.find((entry) => entry.kind === 'put' && entry.status === 'failed');

  return (
    <div className="flex flex-col items-center gap-4 text-center">
      <IconCircleCheck className="size-10 text-success-text" aria-hidden />
      <p className="font-semibold">{t('Paid')}</p>
      {change > 0 && (
        <Due label={t('Change to give back')} amount={change} currency={check.currency} />
      )}
      {folioId && (
        <section
          className="w-full space-y-2 rounded-md border p-3 text-start"
          aria-label={t('eBarimt receipts')}
        >
          <h3 className="text-sm font-semibold">{t('eBarimt receipts')}</h3>
          {receipts.isPending && (
            <p className="text-sm text-muted-foreground">
              {t('pos-checking-receipt', 'Checking receipt status…')}
            </p>
          )}
          <ErrorText error={receipts.error} />
          {receipts.isSuccess && !receipt && (
            <p
              className={
                failure ? 'text-sm text-destructive-text' : 'text-sm text-muted-foreground'
              }
            >
              {failure
                ? t(
                    'pos-receipt-failed',
                    'eBarimt could not be issued. Open the folio to try again.',
                  )
                : t(
                    'pos-no-receipt-issued',
                    'No eBarimt receipt is available yet. Check the folio for updates.',
                  )}
            </p>
          )}
          {receipt && (
            <Button
              variant="outline"
              disabled={printReceipt.isPending}
              onClick={() => printReceipt.mutate({ id: receipt.id })}
            >
              <IconPrinter />
              {t('pos-print-ebarimt', 'Print eBarimt')}
            </Button>
          )}
        </section>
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
