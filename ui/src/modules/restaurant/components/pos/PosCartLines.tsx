import { IconMinus, IconPlus, IconReceipt2, IconTrash } from '@tabler/icons-react';
import { Button } from 'erxes-ui';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Blank } from '~/components/Blank.tsx';
import { Money } from '~/components/Cells.tsx';
import type { CheckEdits } from '@/restaurant/hooks/useCheckLines.ts';
import { isSoldOut, useStockLeft } from '@/restaurant/hooks/useRestaurant.ts';
import type { CheckLine, CheckRecord } from '@/restaurant/types.ts';
import { isPending, LINE_QUANTITY_MAX } from '@/restaurant/utils/checkLines.ts';
import { PosLineEditor } from './PosLineEditor.tsx';

type LineShown = CheckLine['status'] | 'voided';

const LINE_TONES: Record<LineShown, string> = {
  new: 'bg-warning/15 text-warning-text',
  sent: 'bg-info/15 text-info-text',
  ready: 'bg-success/15 text-success-text',
  served: 'bg-primary/10 text-primary-text',
  voided: 'bg-muted text-muted-foreground',
};

/** Where a line is: in the kitchen's hands, or nowhere once its check was voided. */
const LineState = ({ status }: { status: LineShown }) => {
  const { t } = useTranslation('pms');

  const labels = {
    new: t('line-new', 'New'),
    sent: t('line-sent', 'Cooking'),
    ready: t('line-ready', 'Ready'),
    served: t('line-served', 'Served'),
    voided: t('Voided'),
  };

  return (
    <span className={`self-start rounded-sm px-1.5 text-xs font-medium ${LINE_TONES[status]}`}>
      {labels[status]}
    </span>
  );
};

const Quantity = ({
  line,
  disabled,
  soldOut,
  change,
}: {
  line: CheckLine;
  disabled: boolean;
  soldOut: boolean;
  change: (id: string, quantity: number) => void;
}) => {
  const { t } = useTranslation('pms');

  return (
    <div className="flex items-center gap-1">
      <Button
        type="button"
        size="icon"
        variant="outline"
        aria-label={t(line.quantity === 1 ? 'Remove' : 'One less')}
        disabled={disabled}
        onClick={() => change(line.id, line.quantity - 1)}
      >
        {line.quantity === 1 ? <IconTrash /> : <IconMinus />}
      </Button>
      <span className="min-w-7 text-center text-sm font-semibold tabular-nums">
        {line.quantity}
      </span>
      <Button
        type="button"
        size="icon"
        variant="outline"
        aria-label={t('One more')}
        disabled={disabled || soldOut || line.quantity >= LINE_QUANTITY_MAX}
        onClick={() => change(line.id, line.quantity + 1)}
      >
        <IconPlus />
      </Button>
    </div>
  );
};

/**
 * The check's lines, each changed where it stands: − and + count plates, and a tap on the name
 * opens its note or, once the kitchen has it, its removal. A line on its way to the API waits.
 */
export const PosCartLines = ({
  check,
  quickNotes,
  edits,
}: {
  check: CheckRecord;
  quickNotes: string[];
  /** Null when the check is closed or the member may only look. */
  edits: CheckEdits | null;
}) => {
  const { t } = useTranslation('pms');
  const [open, setOpen] = useState('');
  const leftOf = useStockLeft(edits ? check.outletId : '');

  if (!check.lines.length) {
    return (
      <div className="flex flex-1 items-center justify-center p-4">
        <Blank
          icon={IconReceipt2}
          title={t('check-empty', 'Nothing on the check yet')}
          hint={edits && t('pos-empty-check', 'Tap a dish or drink to add it.')}
        />
      </div>
    );
  }

  return (
    <ul className="min-h-0 flex-1 divide-y overflow-y-auto">
      {check.lines.map((line) => {
        const pending = isPending(line);
        const expanded = Boolean(edits) && open === line.id;

        return (
          <li key={line.id} className="flex flex-col gap-2 px-4 py-3" aria-busy={pending}>
            <div className="flex items-start justify-between gap-3">
              <button
                type="button"
                aria-expanded={expanded}
                className="min-w-0 text-start text-sm font-semibold wrap-anywhere hover:underline disabled:hover:no-underline"
                disabled={!edits || pending}
                onClick={() => setOpen(expanded ? '' : line.id)}
              >
                {line.name}
              </button>
              <span className="shrink-0 text-sm font-medium tabular-nums">
                <Money amount={line.quantity * line.unitPrice} currency={check.currency} />
              </span>
            </div>
            {line.note && !expanded && (
              <p className="text-xs text-muted-foreground wrap-anywhere">{line.note}</p>
            )}
            <div className="flex flex-wrap items-center justify-between gap-2">
              <LineState status={check.status === 'voided' ? 'voided' : line.status} />
              {line.status === 'new' && edits ? (
                <Quantity
                  line={line}
                  disabled={pending}
                  soldOut={isSoldOut(leftOf(line.itemId))}
                  change={edits.setQuantity}
                />
              ) : (
                <span className="text-sm text-muted-foreground tabular-nums">
                  × {line.quantity}
                </span>
              )}
            </div>
            {expanded && edits && (
              <PosLineEditor line={line} quickNotes={quickNotes} edits={edits} />
            )}
          </li>
        );
      })}
    </ul>
  );
};
