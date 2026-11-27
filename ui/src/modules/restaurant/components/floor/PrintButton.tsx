import { IconPrinter } from '@tabler/icons-react';
import { Button, toast } from 'erxes-ui';
import { useTranslation } from 'react-i18next';
import type { FloorTable, Outlet } from '@/restaurant/types.ts';
import { openPrintSheet, type SheetMap } from './printSheet.ts';

/** Prints QR cards for the tables, one each, with the hall's plan above them when it is given. */
export const PrintButton = ({
  outlet,
  hall,
  tables,
  map,
  single = false,
}: {
  outlet: Outlet;
  hall: string;
  tables: Pick<FloorTable, 'id' | 'name'>[];
  map?: SheetMap;
  /** One table's card. */
  single?: boolean;
}) => {
  const { t } = useTranslation('pms');
  const domain = outlet.siteDomain;

  const print = () =>
    openPrintSheet({
      title: t('qr-sheet-title', 'QR codes, {{hall}}', {
        hall: single ? `${hall} ${tables[0]?.name ?? ''}` : hall,
      }),
      restaurant: outlet.name,
      hall,
      domain,
      tables,
      map,
      mapTitle: t('floor-of', 'Floor plan of {{hall}}', { hall }),
      tableText: (name) => t('Table {{table}}', { table: name }),
      scanText: t('qr-card-scan', 'Scan to see the menu and order'),
      printLabel: t('Print'),
      printHint: t('qr-sheet-hint', 'Print this page: Ctrl+P, or ⌘P on a Mac.'),
    }).catch((error: unknown) =>
      toast({
        variant: 'destructive',
        title: t('print-failed', 'Could not make the QR sheet'),
        description: error instanceof Error ? error.message : undefined,
      }),
    );

  return (
    <Button
      type="button"
      variant="outline"
      size="sm"
      disabled={!domain || !tables.length}
      title={domain ? undefined : t('qr-needs-site', 'Set the website’s domain to make QR codes.')}
      onClick={() => void print()}
    >
      <IconPrinter />
      {single ? t('print-table-qr', 'Print QR code') : t('print-qr', 'Print QR codes')}
    </Button>
  );
};
