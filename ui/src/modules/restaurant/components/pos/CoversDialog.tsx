import { Button, Dialog } from 'erxes-ui';
import { useTranslation } from 'react-i18next';
import type { FloorTable } from '@/restaurant/types.ts';

const COUNTS = Array.from({ length: 12 }, (_, index) => index + 1);

/** How many sit down, at a tap, as the check opens; skipped, it is left empty. */
export const CoversDialog = ({
  table,
  open,
  busy,
  onClose,
  onOpen,
}: {
  table: FloorTable | null;
  open: boolean;
  busy: boolean;
  onClose: () => void;
  onOpen: (covers: number | null) => void;
}) => {
  const { t } = useTranslation('pms');

  return (
    <Dialog open={open} onOpenChange={(next) => !next && onClose()}>
      <Dialog.Content className="sm:max-w-sm">
        <div className="flex flex-col gap-4">
          <Dialog.Header>
            <Dialog.Title>
              {table ? t('Table {{table}}', { table: table.name }) : t('Takeaway or counter')}
            </Dialog.Title>
            <Dialog.Description>{t('How many guests?')}</Dialog.Description>
          </Dialog.Header>
          <div className="grid grid-cols-6 gap-2">
            {COUNTS.map((count) => (
              <Button
                key={count}
                variant={count === table?.seats ? 'default' : 'outline'}
                className="h-10"
                disabled={busy}
                onClick={() => onOpen(count)}
              >
                {count}
              </Button>
            ))}
          </div>
          <Dialog.Footer>
            <Button variant="ghost" disabled={busy} onClick={() => onOpen(null)}>
              {t('Skip')}
            </Button>
          </Dialog.Footer>
        </div>
      </Dialog.Content>
    </Dialog>
  );
};
