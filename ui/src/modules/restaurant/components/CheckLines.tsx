import {
  IconLock,
  IconMinus,
  IconPlus,
  IconReceipt2,
  IconReceiptOff,
  IconTrash,
} from '@tabler/icons-react';
import { useMutation } from '@tanstack/react-query';
import { Button } from 'erxes-ui';
import { useTranslation } from 'react-i18next';
import { Blank } from '~/components/Blank.tsx';
import { Money } from '~/components/Cells.tsx';
import { DetailSection } from '~/components/Panel.tsx';
import { RecordRows } from '~/components/RecordRows.tsx';
import { useAfterChange } from '~/lib/mutate.ts';
import { orpc } from '~/orpc.ts';
import { isSoldOut, useMenu, useStockLeft } from '@/restaurant/hooks/useRestaurant.ts';
import type { CheckLine, CheckRecord } from '@/restaurant/types.ts';
import { LINE_QUANTITY_MAX } from '@/restaurant/utils/checkLines.ts';
import { MenuGrid } from './MenuGrid.tsx';
import { NoMenu } from './SetUp.tsx';

const LineRow = ({
  line,
  currency,
  editable,
  soldOut,
}: {
  line: CheckLine;
  currency: string;
  editable: boolean;
  soldOut: boolean;
}) => {
  const { t } = useTranslation('pms');
  const after = useAfterChange();
  const update = useMutation(orpc.check.updateLine.mutationOptions(after));
  const remove = useMutation(orpc.check.removeLine.mutationOptions(after));
  const busy = update.isPending || remove.isPending;

  const setQuantity = (quantity: number) =>
    quantity < 1 ? remove.mutate({ id: line.id }) : update.mutate({ id: line.id, quantity });

  return (
    <li className="flex items-center gap-2 px-2 py-1.5 text-sm">
      <span className="flex min-w-0 flex-1 flex-col">
        <span className="font-medium wrap-anywhere">{line.name}</span>
        {line.note && <span className="text-muted-foreground wrap-anywhere">{line.note}</span>}
      </span>
      {editable ? (
        <span className="flex flex-none items-center gap-1">
          <Button
            variant="ghost"
            size="icon"
            aria-label={t('One less')}
            disabled={busy}
            onClick={() => setQuantity(line.quantity - 1)}
          >
            <IconMinus />
          </Button>
          <span className="w-6 text-center tabular-nums">{line.quantity}</span>
          <Button
            variant="ghost"
            size="icon"
            aria-label={t('One more')}
            disabled={busy || soldOut || line.quantity >= LINE_QUANTITY_MAX}
            onClick={() => setQuantity(line.quantity + 1)}
          >
            <IconPlus />
          </Button>
          <Button
            variant="ghost"
            size="icon"
            aria-label={t('Remove {{name}}', { name: line.name })}
            disabled={busy}
            onClick={() => remove.mutate({ id: line.id })}
          >
            <IconTrash />
          </Button>
        </span>
      ) : (
        <span className="flex-none tabular-nums">×{line.quantity}</span>
      )}
      <span className="w-28 flex-none text-right tabular-nums">
        <Money amount={line.quantity * line.unitPrice} currency={currency} />
      </span>
    </li>
  );
};

export const CheckLines = ({ check, editable }: { check: CheckRecord; editable: boolean }) => {
  const { t } = useTranslation('pms');
  const leftOf = useStockLeft(editable ? check.outletId : '');

  return (
    <DetailSection title={t('On the check')}>
      <RecordRows
        loading={false}
        error={null}
        empty={!check.lines.length && t('check-empty', 'Nothing on the check yet')}
        icon={IconReceipt2}
        hint={
          editable ? t('check-empty-hint', 'Pick a dish or drink from the menu below.') : undefined
        }
      >
        {check.lines.map((line) => (
          <LineRow
            key={line.id}
            line={line}
            currency={check.currency}
            soldOut={isSoldOut(leftOf(line.itemId))}
            // A line the kitchen has comes off on the POS, with a reason.
            editable={editable && line.status === 'new'}
          />
        ))}
      </RecordRows>
      <p className="flex justify-between px-2 pt-2 text-sm font-medium">
        <span>{t('Total')}</span>
        <Money amount={check.total} currency={check.currency} />
      </p>
      <p className="px-2 text-xs text-muted-foreground">
        {t('check-tax-note', 'Before tax: the folio adds the property’s tax where it is on top.')}
      </p>
    </DetailSection>
  );
};

/** The outlet's menu: a tap puts one on the check, a tap again one more. */
export const CheckMenu = ({ check }: { check: CheckRecord }) => {
  const { t } = useTranslation('pms');
  const menu = useMenu(check.outletId, true);
  const leftOf = useStockLeft(check.outletId);
  const add = useMutation(orpc.check.addLine.mutationOptions(useAfterChange()));
  const items = menu.data ?? [];

  return (
    <DetailSection title={t('Menu')}>
      {menu.data && !items.length ? (
        <NoMenu size="section" />
      ) : (
        <RecordRows loading={menu.isPending} error={menu.error} empty={false}>
          <li className="p-1">
            <MenuGrid
              items={items}
              leftOf={leftOf}
              disabled={add.isPending}
              onPick={(item) => add.mutate({ checkId: check.id, itemId: item.id })}
            />
          </li>
        </RecordRows>
      )}
    </DetailSection>
  );
};

/** In place of the menu, when nothing more can go on the check: why not. */
export const NoOrdering = ({ open }: { open: boolean }) => {
  const { t } = useTranslation('pms');

  return open ? (
    <Blank
      icon={IconLock}
      title={t('pos-view-only', 'You can view this check only')}
      hint={t('pos-view-only-hint', 'Ordering takes the right to work checks. A manager gives it.')}
    />
  ) : (
    <Blank
      icon={IconReceiptOff}
      title={t('pos-closed-title', 'This check is closed')}
      hint={t(
        'pos-closed-hint',
        'It was paid, charged to a room or voided. Open a new check for more.',
      )}
    />
  );
};
