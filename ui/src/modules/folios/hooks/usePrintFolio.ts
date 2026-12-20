import { TZDate } from '@date-fns/tz';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { toast, useFormat } from 'erxes-ui';
import { useTranslation } from 'react-i18next';
import { useErrorText } from '~/lib/errors.ts';
import { useLabel } from '~/lib/format.ts';
import { useMoneyText } from '~/lib/money.ts';
import { printPage } from '~/lib/printPage.ts';
import { orpc } from '~/orpc.ts';
import { useChargeName } from '@/folios/hooks/useChargeName.ts';
import { statementHtml } from '@/folios/utils/statement.ts';

/**
 * Prints a folio's statement, the guest's bill, through the browser's print dialog. It reads the
 * folio afresh, so the bill shows what was posted up to the moment it prints.
 */
export const usePrintFolio = () => {
  const { t } = useTranslation('pms');
  const queryClient = useQueryClient();
  const format = useFormat();
  const moneyText = useMoneyText();
  const chargeName = useChargeName();
  const valueName = useLabel();
  const errorText = useErrorText();

  return useMutation({
    mutationFn: async (folioId: string) => {
      const folio = await queryClient.query(
        orpc.folio.get.queryOptions({ input: { id: folioId } }),
      );

      const property = await queryClient.query(
        orpc.property.get.queryOptions({ input: { id: folio.propertyId } }),
      );

      const atHotel = (value: string | Date) =>
        format.dateTime(new TZDate(new Date(value).getTime(), property.timezone));

      return statementHtml(folio, property, {
        t: (text) => t(text),
        money: (amount) => moneyText(amount, folio.currency),
        day: (value) => format.date(`${value}T00:00:00`),
        moment: atHotel,
        chargeName,
        methodName: valueName,
        now: atHotel(new Date()),
      });
    },
    onSuccess: (html) =>
      printPage(html).catch(() => {
        toast({ variant: 'destructive', title: t('The folio didn’t print. Try again.') });
      }),
    onError: (error) => {
      toast({ variant: 'destructive', title: errorText(error) });
    },
  });
};
