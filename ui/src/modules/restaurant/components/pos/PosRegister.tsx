import {
  IconCashRegister,
  IconChevronDown,
  IconChevronUp,
  IconListDetails,
  IconPlus,
} from '@tabler/icons-react';
import { useIsMutating, useMutation } from '@tanstack/react-query';
import { Button, Skeleton, cn } from 'erxes-ui';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Blank } from '~/components/Blank.tsx';
import { Money } from '~/components/Cells.tsx';
import { ErrorText } from '~/components/Page.tsx';
import { useAccess } from '~/lib/access.tsx';
import { useAfterChange } from '~/lib/mutate.ts';
import { orpc } from '~/orpc.ts';
import { useCheck } from '@/restaurant/hooks/useRestaurant.ts';
import type { CheckRecord, Outlet } from '@/restaurant/types.ts';
import { NoOrdering } from '@/restaurant/components/CheckLines.tsx';
import { PosMenu } from './PosMenu.tsx';
import { PosTicket } from './PosTicket.tsx';
import { RoomOrderButton } from './QuickOrders.tsx';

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

const useRegisterCheck = (outletId: string, checkId: string, onPick: (id: string) => void) => {
  const check = useCheck(checkId);

  const starting = useMutation(
    orpc.check.open.mutationOptions(useAfterChange(({ id }) => onPick(id))),
  );

  const add = useMutation(orpc.check.addLine.mutationOptions(useAfterChange()));
  const busy = useIsMutating({ mutationKey: orpc.check.key() }) > 0;

  return {
    check,
    busy,
    addItem: (itemId: string) => {
      if (busy) return;

      if (checkId) {
        add.mutate({ checkId, itemId });

        return;
      }

      starting.mutate(
        { outletId, tableId: null, covers: null },
        {
          onSuccess: ({ id }) => add.mutate({ checkId: id, itemId }),
        },
      );
    },
  };
};

const RegisterBar = ({
  outlet,
  checkId,
  busy,
  paying,
  onTables,
  onNew,
  onPick,
}: {
  outlet: Outlet;
  checkId: string;
  busy: boolean;
  paying: boolean;
  onTables: () => void;
  onNew: () => void;
  onPick: (id: string) => void;
}) => {
  const { t } = useTranslation('pms');

  return (
    <div className="flex flex-wrap items-center gap-2 border-b px-3 py-2 sm:px-4">
      <Button variant="outline" onClick={onTables} disabled={paying || busy}>
        <IconListDetails />
        {t('pos-tables-checks', 'Tables and open checks')}
      </Button>
      <RoomOrderButton outlet={outlet} disabled={paying || busy} onPick={onPick} />
      {checkId && !paying && (
        <Button variant="ghost" className="ms-auto" onClick={onNew} disabled={busy}>
          <IconPlus />
          {t('pos-new-check', 'New check')}
        </Button>
      )}
    </div>
  );
};

interface RegisterProps {
  outlet: Outlet;
  checkId: string;
  onPick: (id: string) => void;
  onNew: () => void;
  onTables: () => void;
}

export const PosRegister = ({ outlet, checkId, onPick, onNew, onTables }: RegisterProps) => {
  const { t } = useTranslation('pms');
  const { can, readOnly } = useAccess();
  const { check, busy, addItem } = useRegisterCheck(outlet.id, checkId, onPick);
  const [open, setOpen] = useState(false);
  const [paying, setPaying] = useState(false);
  const active = check.data?.outletId === outlet.id ? check.data : undefined;
  const canOrder = !readOnly && can('pms.check.work') && (!checkId || active?.status === 'open');

  const reset = () => {
    setPaying(false);
    setOpen(false);
    onNew();
  };

  return (
    <>
      <RegisterBar
        outlet={outlet}
        checkId={checkId}
        busy={busy}
        paying={paying}
        onTables={onTables}
        onNew={reset}
        onPick={onPick}
      />
      <ErrorText error={check.error} />
      <div className="flex min-h-0 flex-1 flex-col overflow-hidden lg:flex-row">
        <div className={cn('min-h-0 min-w-0 flex-1 flex-col', open ? 'hidden lg:flex' : 'flex')}>
          {canOrder ? (
            <PosMenu
              outletId={outlet.id}
              disabled={paying || busy}
              lines={active?.lines ?? []}
              onPick={({ id }) => addItem(id)}
            />
          ) : (
            active && <NoOrdering open={active.status === 'open'} />
          )}
        </div>
        <aside
          aria-label={t('Check')}
          className={cn(
            'flex min-h-0 flex-col border-t bg-background lg:w-96 lg:flex-none lg:border-s lg:border-t-0 xl:w-112',
            open ? 'flex-1' : 'shrink-0',
          )}
        >
          <MobileCheck
            check={active}
            currency={outlet.currency}
            expanded={open}
            onToggle={() => setOpen((current) => !current)}
          />
          <div className={cn('min-h-0 flex-1 flex-col', open ? 'flex' : 'hidden lg:flex')}>
            {active ? (
              <PosTicket
                key={active.id}
                check={active}
                quickNotes={outlet.quickNotes}
                busy={busy}
                paying={paying}
                onPaying={setPaying}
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
      </div>
    </>
  );
};
