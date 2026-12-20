import { IconMinus, IconPlus, IconReceipt2, IconTrash } from '@tabler/icons-react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Button } from 'erxes-ui';
import { useTranslation } from 'react-i18next';
import { Blank } from '~/components/Blank.tsx';
import { Money } from '~/components/Cells.tsx';
import { useAfterChange } from '~/lib/mutate.ts';
import { orpc } from '~/orpc.ts';
import type { CheckLine, CheckRecord } from '@/restaurant/types.ts';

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
  change,
}: {
  line: CheckLine;
  disabled: boolean;
  change: (line: CheckLine, quantity: number) => void;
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
        onClick={() => change(line, line.quantity - 1)}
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
        disabled={disabled || line.quantity >= 999}
        onClick={() => change(line, line.quantity + 1)}
      >
        <IconPlus />
      </Button>
    </div>
  );
};

const useCartQuantity = () => {
  const client = useQueryClient();

  const opts = {
    ...useAfterChange(),
    onSuccess: () => client.invalidateQueries({ queryKey: orpc.key() }),
  };

  const update = useMutation(orpc.check.updateLine.mutationOptions(opts));
  const remove = useMutation(orpc.check.removeLine.mutationOptions(opts));

  return (line: CheckLine, quantity: number) => {
    if (quantity > 0) update.mutate({ id: line.id, quantity });
    else remove.mutate({ id: line.id });
  };
};

export const PosCartLines = ({
  check,
  busy,
  onPick,
}: {
  check: CheckRecord;
  busy: boolean;
  onPick: ((line: CheckLine) => void) | null;
}) => {
  const { t } = useTranslation('pms');
  const change = useCartQuantity();

  if (!check.lines.length) {
    return (
      <div className="flex flex-1 items-center justify-center p-4">
        <Blank
          icon={IconReceipt2}
          title={t('check-empty', 'Nothing on the check yet')}
          hint={onPick && t('pos-empty-check', 'Tap a dish or drink to add it.')}
        />
      </div>
    );
  }

  return (
    <ul className="min-h-0 flex-1 divide-y overflow-y-auto">
      {check.lines.map((line) => (
        <li key={line.id} className="flex flex-col gap-2 px-4 py-3">
          <div className="flex items-start justify-between gap-3">
            <button
              type="button"
              className="min-w-0 text-start text-sm font-semibold wrap-anywhere hover:underline disabled:hover:no-underline"
              disabled={!onPick || busy}
              onClick={() => onPick?.(line)}
            >
              {line.name}
            </button>
            <span className="shrink-0 text-sm font-medium tabular-nums">
              <Money amount={line.quantity * line.unitPrice} currency={check.currency} />
            </span>
          </div>
          {line.note && <p className="text-xs text-muted-foreground wrap-anywhere">{line.note}</p>}
          <div className="flex flex-wrap items-center justify-between gap-2">
            <LineState status={check.status === 'voided' ? 'voided' : line.status} />
            {line.status === 'new' && onPick ? (
              <Quantity line={line} disabled={busy} change={change} />
            ) : (
              <span className="text-sm text-muted-foreground tabular-nums">× {line.quantity}</span>
            )}
          </div>
        </li>
      ))}
    </ul>
  );
};
