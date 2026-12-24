import { cn } from 'erxes-ui';
import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { Money } from '~/components/Cells.tsx';
import type { CheckRecord } from '@/restaurant/types.ts';
import { PosCartLines } from './PosCartLines.tsx';

const Row = ({
  label,
  children,
  strong,
  className,
}: {
  label: string;
  children: ReactNode;
  strong?: boolean;
  className?: string;
}) => (
  <p
    className={cn(
      'flex justify-between gap-2',
      strong ? 'text-base font-semibold' : 'text-sm',
      className,
    )}
  >
    <span className={strong ? undefined : 'text-muted-foreground'}>{label}</span>
    <span className="tabular-nums">{children}</span>
  </p>
);

/** What the check comes to, read down to the total it is paid by. */
export const CheckTotals = ({ check }: { check: CheckRecord }) => {
  const { t } = useTranslation('pms');

  return (
    <div className="flex flex-col gap-1 border-t bg-muted/40 px-3 py-2.5">
      <Row label={t('Subtotal')}>
        <Money amount={check.subtotal} currency={check.currency} />
      </Row>
      {check.discount > 0 && (
        <Row
          label={
            check.discountReason ? `${t('Discount')} · ${check.discountReason}` : t('Discount')
          }
          className="text-success"
        >
          −<Money amount={check.discount} currency={check.currency} />
        </Row>
      )}
      {check.tax > 0 && (
        <Row label={t('Tax')}>
          <Money amount={check.tax} currency={check.currency} />
        </Row>
      )}
      <Row label={t('Total')} strong>
        <Money amount={check.due} currency={check.currency} />
      </Row>
      {check.paid !== null && (
        <Row label={t('Paid')}>
          <Money amount={check.paid} currency={check.currency} />
        </Row>
      )}
    </div>
  );
};

/** The check being paid, beside the keypad: its lines as they stand and its totals, read only. */
export const PosReceipt = ({ check, className }: { check: CheckRecord; className?: string }) => {
  const { t } = useTranslation('pms');

  return (
    <aside
      aria-label={t('Receipt')}
      className={cn('flex min-h-0 flex-col bg-background', className)}
    >
      <header className="flex items-baseline justify-between gap-2 border-b px-4 py-3">
        <h3 className="text-sm font-semibold">{t('Receipt')}</h3>
        <span className="text-sm text-muted-foreground tabular-nums">{check.number}</span>
      </header>
      <PosCartLines check={check} quickNotes={[]} edits={null} />
      <CheckTotals check={check} />
    </aside>
  );
};
