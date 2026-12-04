import { IconDownload } from '@tabler/icons-react';
import { useMutation } from '@tanstack/react-query';
import { Button, toast } from 'erxes-ui';
import { useTranslation } from 'react-i18next';
import { useErrorText } from '~/lib/errors.ts';
import { type CsvCell, reportCsv } from '@/reports/utils/csv.ts';

export const ReportDownload = ({
  name,
  label,
  rows,
}: {
  name: string;
  label?: string;
  rows: () => CsvCell[][] | Promise<CsvCell[][]>;
}) => {
  const { t } = useTranslation('pms');
  const errorText = useErrorText();

  const download = useMutation({
    mutationFn: async () => {
      const blob = new Blob([reportCsv(await rows())], { type: 'text/csv;charset=utf-8' });
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = `pms-${name}.csv`;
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
