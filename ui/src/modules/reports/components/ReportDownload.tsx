import { IconDownload } from '@tabler/icons-react';
import { useMutation } from '@tanstack/react-query';
import { Button, toast } from 'erxes-ui';
import { useTranslation } from 'react-i18next';
import { useErrorText } from '~/lib/errors.ts';
import { useScopedProperty } from '~/lib/scopedProperty.ts';
import { type CsvCell, csvFileName, type CsvPeriod, reportCsv } from '@/reports/utils/csv.ts';

/**
 * Downloads a report of the page's property as a CSV, named after the report, the property's code
 * and the period it covers, if any.
 */
export const ReportDownload = ({
  name,
  period,
  label,
  rows,
}: {
  name: string;
  period?: CsvPeriod;
  label?: string;
  rows: () => CsvCell[][] | Promise<CsvCell[][]>;
}) => {
  const { t } = useTranslation('pms');
  const errorText = useErrorText();
  const { code } = useScopedProperty();

  const fileName = period
    ? csvFileName(name, code, period.from, period.to)
    : csvFileName(name, code);

  const download = useMutation({
    mutationFn: async () => {
      const blob = new Blob([reportCsv(await rows())], { type: 'text/csv;charset=utf-8' });
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = fileName;
      document.body.append(link);
      link.click();
      link.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 1_000);
    },
    onError: (error) => toast({ variant: 'destructive', title: errorText(error) }),
  });

  const caption = download.isPending ? t('Loading…') : t('Download CSV');

  return (
    <Button
      type="button"
      size="sm"
      variant="outline"
      disabled={download.isPending}
      aria-label={label ? `${caption} · ${label}` : undefined}
      onClick={() => download.mutate()}
    >
      <IconDownload aria-hidden />
      {caption}
    </Button>
  );
};
