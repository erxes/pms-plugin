import { useMutation } from '@tanstack/react-query';
import { cn } from 'erxes-ui';
import { useState } from 'react';
import { PageBody } from '~/components/Page.tsx';
import { useAccess } from '~/lib/access.tsx';
import { useAfterChange } from '~/lib/mutate.ts';
import { orpc } from '~/orpc.ts';
import { NoOrdering } from '@/restaurant/components/CheckLines.tsx';
import type { PosPane } from '@/restaurant/hooks/usePosPane.ts';
import type { FloorTable, Outlet } from '@/restaurant/types.ts';
import { CoversDialog } from './CoversDialog.tsx';
import { PosFloor } from './PosFloor.tsx';
import { PosMenu } from './PosMenu.tsx';
import { CheckSide, useRegisterCheck } from './PosRegister.tsx';

/** The outlet's tables: a taken one opens its check, a free one seats guests at it. */
const FloorPane = ({ outlet, onPick }: { outlet: Outlet; onPick: (id: string) => void }) => {
  const { can, readOnly } = useAccess();
  const [seating, setSeating] = useState<{ table: FloorTable | null }>();

  const start = useMutation(
    orpc.check.open.mutationOptions(
      useAfterChange((opened) => {
        setSeating(undefined);
        onPick(opened.id);
      }),
    ),
  );

  return (
    <div className="min-h-0 flex-1 overflow-y-auto">
      <PageBody width="full">
        <PosFloor
          outlet={outlet}
          canOpen={!readOnly && can('pms.check.work') && outlet.active}
          opening={start.isPending}
          onPick={onPick}
          onOpen={(table) => setSeating({ table })}
        />
      </PageBody>
      <CoversDialog
        table={seating?.table ?? null}
        open={Boolean(seating)}
        busy={start.isPending}
        onClose={() => setSeating(undefined)}
        onOpen={(covers) =>
          start.mutate({ outletId: outlet.id, tableId: seating?.table?.id ?? null, covers })
        }
      />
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
 * opens its check and brings the menu back, so the waiter goes on ordering.
 */
export const PosWorkspace = ({ outlet, pane, checkId, onPick, onNew }: WorkspaceProps) => {
  const { can, readOnly } = useAccess();
  const { check, busy, addItem } = useRegisterCheck(outlet.id, checkId, onPick);
  const [expanded, setExpanded] = useState(false);
  // Paying belongs to one check: picking another table shows that one's lines.
  const [payingFor, setPayingFor] = useState('');
  const paying = Boolean(checkId) && payingFor === checkId;
  const active = check.data?.outletId === outlet.id ? check.data : undefined;
  const canOrder = !readOnly && can('pms.check.work') && (!checkId || active?.status === 'open');

  return (
    <div className="flex min-h-0 flex-1 flex-col overflow-hidden lg:flex-row">
      <div className={cn('min-h-0 min-w-0 flex-1 flex-col', expanded ? 'hidden lg:flex' : 'flex')}>
        {pane === 'tables' ? (
          <FloorPane outlet={outlet} onPick={onPick} />
        ) : canOrder ? (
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
      <CheckSide
        outlet={outlet}
        checkId={checkId}
        check={check}
        active={active}
        expanded={expanded}
        busy={busy}
        paying={paying}
        onPaying={(on) => setPayingFor(on ? checkId : '')}
        onExpand={setExpanded}
        onPick={onPick}
        onNew={onNew}
      />
    </div>
  );
};
