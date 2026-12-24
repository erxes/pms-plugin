import { cn } from 'erxes-ui';
import { useState } from 'react';
import { PageBody } from '~/components/Page.tsx';
import { useAccess } from '~/lib/access.tsx';
import { NoOrdering } from '@/restaurant/components/CheckLines.tsx';
import { useOpenCheck } from '@/restaurant/hooks/useOpenCheck.ts';
import type { PosPane } from '@/restaurant/hooks/usePosPane.ts';
import type { Outlet } from '@/restaurant/types.ts';
import { PosFloor } from './PosFloor.tsx';
import { PosMenu } from './PosMenu.tsx';
import { PosPayment } from './PosPayment.tsx';
import { CheckSide, useRegisterCheck } from './PosRegister.tsx';

/**
 * The outlet's tables: a taken one opens its check, a free one opens a check at it at once. The
 * check's header counts the guests, so no question stands between the waiter and the menu.
 */
const FloorPane = ({ outlet, onPick }: { outlet: Outlet; onPick: (id: string) => void }) => {
  const { can, readOnly } = useAccess();

  const start = useOpenCheck(onPick);

  return (
    <div className="min-h-0 flex-1 overflow-y-auto">
      <PageBody width="full">
        <PosFloor
          outlet={outlet}
          canOpen={!readOnly && can('pms.check.work') && outlet.active}
          opening={start.isPending}
          onPick={onPick}
          onOpen={(table) =>
            start.mutate({ outletId: outlet.id, tableId: table?.id ?? null, covers: null })
          }
        />
      </PageBody>
    </div>
  );
};

interface WorkspaceProps {
  outlet: Outlet;
  pane: PosPane;
  checkId: string;
  onPick: (id: string) => void;
  onNew: () => void;
}

/**
 * The register: the tables or the menu on the left, the check on the right. Picking a table
 * opens its check and brings the menu back, so the waiter goes on ordering. Paying takes the
 * whole register: the keypad on the left, the check's receipt on the right.
 */
export const PosWorkspace = ({ outlet, pane, checkId, onPick, onNew }: WorkspaceProps) => {
  const { can, readOnly } = useAccess();
  const { check, busy, addItem } = useRegisterCheck(outlet.id, checkId, onPick);
  const [expanded, setExpanded] = useState(false);
  // Paying belongs to one check: picking another table shows that one's lines.
  const [payingFor, setPayingFor] = useState('');
  const paying = Boolean(checkId) && payingFor === checkId;
  const active = check.data?.outletId === outlet.id ? check.data : undefined;
  // The menu stays while a picked check loads: taking it away and back would flicker, and lose
  // the category, the search and the place the waiter had scrolled to.
  const orderable = !checkId || check.isPending || active?.status === 'open';
  const canOrder = !readOnly && can('pms.check.work') && orderable;

  const done = () => {
    setPayingFor('');
    setExpanded(false);
    onNew();
  };

  if (paying && active) {
    return <PosPayment check={active} onClose={() => setPayingFor('')} onDone={done} />;
  }

  return (
    <div className="flex min-h-0 flex-1 flex-col overflow-hidden lg:flex-row">
      <div className={cn('min-h-0 min-w-0 flex-1 flex-col', expanded ? 'hidden lg:flex' : 'flex')}>
        {pane === 'tables' ? (
          <FloorPane outlet={outlet} onPick={onPick} />
        ) : canOrder ? (
          <PosMenu outletId={outlet.id} lines={active?.lines ?? []} onPick={addItem} />
        ) : (
          active && <NoOrdering open={active.status === 'open'} />
        )}
      </div>
      <CheckSide
        outlet={outlet}
        checkId={checkId}
        check={check}
        active={active}
        expanded={expanded}
        busy={busy}
        onPay={() => setPayingFor(checkId)}
        onExpand={setExpanded}
        onPick={onPick}
        onNew={onNew}
      />
    </div>
  );
};
