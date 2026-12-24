import { IconCashRegister, IconChevronDown, IconChevronUp } from '@tabler/icons-react';
import { useIsMutating, useMutation } from '@tanstack/react-query';
import { Skeleton, cn } from 'erxes-ui';
import { useCallback, useEffect, useRef } from 'react';
import { useTranslation } from 'react-i18next';
import { Blank } from '~/components/Blank.tsx';
import { Money } from '~/components/Cells.tsx';
import { ErrorText } from '~/components/Page.tsx';
import { useAfterChange } from '~/lib/mutate.ts';
import { orpc } from '~/orpc.ts';
import { useAddDish } from '@/restaurant/hooks/useCheckLines.ts';
import { useCheck } from '@/restaurant/hooks/useRestaurant.ts';
import type { CheckRecord, Outlet, OutletItem } from '@/restaurant/types.ts';
import { PosTicket } from './PosTicket.tsx';

const MobileCheck = ({
  check,
  expanded,
  currency,
  onToggle,
}: {
  check?: CheckRecord;
  expanded: boolean;
  currency: string;
  onToggle: () => void;
}) => {
  const { t } = useTranslation('pms');
  const count = check?.lines.reduce((total, line) => total + line.quantity, 0) ?? 0;
  const ToggleIcon = expanded ? IconChevronDown : IconChevronUp;

  return (
    <button
      type="button"
      aria-expanded={expanded}
      onClick={onToggle}
      className="flex w-full items-center gap-2 px-4 py-3 text-sm font-semibold lg:hidden"
    >
      <span className="flex-1 text-start">
        {t('pos-check-items', 'Check · {{count}} items', { count })}
      </span>
      <Money amount={check?.due ?? 0} currency={currency} />
      <ToggleIcon className="size-4" aria-hidden />
    </button>
  );
};

const StartCheck = () => {
  const { t } = useTranslation('pms');

  return (
    <div className="flex min-h-40 flex-1 items-center justify-center px-4 py-6">
      <Blank
        icon={IconCashRegister}
        title={t('pos-new-check', 'New check')}
        hint={t('pos-empty-check', 'Tap a dish or drink to add it.')}
      />
    </div>
  );
};

/** Taps made while a check opens, and the check once it exists. */
type Waiting = { items: OutletItem[]; openedId?: string };

/**
 * The check on the till and a tap on the menu. A tap shows on the check at once; a tap with no
 * check open opens one first, and the taps made while it opens follow it there. They wait until
 * the till shows the new check, so they run in its queue with every later tap, in order.
 */
export const useRegisterCheck = (
  outletId: string,
  checkId: string,
  onPick: (id: string) => void,
) => {
  const check = useCheck(checkId);
  const waiting = useRef<Waiting>(undefined);
  const starting = useMutation(orpc.check.open.mutationOptions(useAfterChange()));
  const { mutate: addDish } = useAddDish(checkId);

  const flush = useCallback(
    (id: string) => {
      const queued = waiting.current;

      if (!id || queued?.openedId !== id) return;

      waiting.current = undefined;

      for (const item of queued.items) addDish({ checkId: id, item });
    },
    [addDish],
  );

  useEffect(() => flush(checkId), [checkId, flush]);

  return {
    check,
    /** A change still on its way holds back sending and paying, whose totals would be stale. */
    busy: useIsMutating({ mutationKey: orpc.check.key() }) > 0,
    addItem: (item: OutletItem) => {
      if (checkId) {
        flush(checkId);
        addDish({ checkId, item });

        return;
      }

      if (waiting.current && !waiting.current.openedId) {
        waiting.current.items.push(item);

        return;
      }

      const queued: Waiting = { items: [item] };

      waiting.current = queued;
      starting.mutate(
        { outletId, tableId: null, covers: null },
        {
          onSuccess: ({ id }) => {
            // Marked before the till shows the check, so its first render finds the taps.
            queued.openedId = id;
            onPick(id);
          },
          onError: () => {
            if (waiting.current === queued) waiting.current = undefined;
          },
        },
      );
    },
  };
};

interface CheckSideProps {
  outlet: Outlet;
  checkId: string;
  check: ReturnType<typeof useCheck>;
  active: CheckRecord | undefined;
  expanded: boolean;
  busy: boolean;
  onPay: () => void;
  onExpand: (expanded: boolean) => void;
  onPick: (id: string) => void;
  onNew: () => void;
}

/** The check beside the floor or the menu: its lines, totals, kitchen and payment. */
export const CheckSide = ({
  outlet,
  checkId,
  check,
  active,
  expanded,
  busy,
  onPay,
  onExpand,
  onPick,
  onNew,
}: CheckSideProps) => {
  const { t } = useTranslation('pms');

  const reset = () => {
    onExpand(false);
    onNew();
  };

  return (
    <aside
      aria-label={t('Check')}
      className={cn(
        'flex min-h-0 flex-col border-t bg-background lg:w-96 lg:flex-none lg:border-s lg:border-t-0 xl:w-112',
        expanded ? 'flex-1' : 'shrink-0',
      )}
    >
      <MobileCheck
        check={active}
        currency={outlet.currency}
        expanded={expanded}
        onToggle={() => onExpand(!expanded)}
      />
      <div className={cn('min-h-0 flex-1 flex-col', expanded ? 'flex' : 'hidden lg:flex')}>
        <ErrorText error={check.error} />
        {active ? (
          <PosTicket
            key={active.id}
            check={active}
            quickNotes={outlet.quickNotes}
            busy={busy}
            onPay={onPay}
            onSplit={onPick}
            onDone={reset}
          />
        ) : checkId && check.isPending ? (
          <Skeleton className="m-3 h-32" />
        ) : (
          <StartCheck />
        )}
      </div>
    </aside>
  );
};
