import {
  IconArrowLeft,
  IconCashRegister,
  IconLock,
  IconPencil,
  IconReceiptOff,
  IconToolsKitchen2,
} from '@tabler/icons-react';
import { useMutation } from '@tanstack/react-query';
import { Button, buttonVariants, Skeleton } from 'erxes-ui';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link, useSearchParams } from 'react-router-dom';
import { Blank } from '~/components/Blank.tsx';
import { type ActiveProperty, ErrorText, ScopedPage } from '~/components/Page.tsx';
import { useAccess } from '~/lib/access.tsx';
import { useAfterChange } from '~/lib/mutate.ts';
import { useProperty } from '~/lib/property.tsx';
import { orpc } from '~/orpc.ts';
import { hallPath } from '@/restaurant/components/OutletHalls.tsx';
import { CoversDialog } from '@/restaurant/components/pos/CoversDialog.tsx';
import { PosFloor } from '@/restaurant/components/pos/PosFloor.tsx';
import { PosMenu } from '@/restaurant/components/pos/PosMenu.tsx';
import { PosTicket } from '@/restaurant/components/pos/PosTicket.tsx';
import { NoOutlets } from '@/restaurant/components/SetUp.tsx';
import { FullScreenToggle, OutletTabs } from '@/restaurant/components/screen/Screen.tsx';
import { useCheck } from '@/restaurant/hooks/useRestaurant.ts';
import { CHECK_QUERY, useOutletChoice } from '@/restaurant/hooks/useOutletChoice.ts';
import type { FloorTable, Outlet } from '@/restaurant/types.ts';

/** The check on the screen, kept in the address so a reload stays on it. */
const usePicked = () => {
  const [params, setParams] = useSearchParams();

  const pick = (id: string | null) =>
    setParams((now) => {
      if (id) now.set(CHECK_QUERY, id);
      else now.delete(CHECK_QUERY);

      return now;
    });

  return { picked: params.get(CHECK_QUERY) ?? '', pick };
};

/** In place of the menu, when nothing more can go on the check: why not. */
const NoOrdering = ({ open }: { open: boolean }) => {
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

/** One check: the menu to order from beside its ticket. */
const Order = ({
  outlet,
  checkId,
  onBack,
  onPick,
}: {
  outlet: Outlet;
  checkId: string;
  onBack: () => void;
  onPick: (id: string) => void;
}) => {
  const { t } = useTranslation('pms');
  const { can } = useAccess();
  const check = useCheck(checkId);
  const add = useMutation(orpc.check.addLine.mutationOptions(useAfterChange()));
  const takes = check.data?.status === 'open' && can('pms.check.work');

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto p-4 lg:flex-row lg:overflow-hidden">
      <div className="flex min-h-0 min-w-0 flex-1 flex-col gap-3">
        <Button variant="outline" className="self-start" onClick={onBack}>
          <IconArrowLeft />
          {t('Tables')}
        </Button>
        {takes ? (
          <PosMenu
            outletId={outlet.id}
            disabled={add.isPending}
            onPick={(item) => add.mutate({ checkId, itemId: item.id })}
          />
        ) : (
          check.data && <NoOrdering open={check.data.status === 'open'} />
        )}
      </div>
      <ErrorText error={check.error} />
      {check.isPending && <Skeleton className="h-96 lg:w-80" />}
      {check.data && (
        <PosTicket
          check={check.data}
          quickNotes={outlet.quickNotes}
          onSplit={onPick}
          onDone={onBack}
        />
      )}
    </div>
  );
};

const Floor = ({ outlet, onPick }: { outlet: Outlet; onPick: (id: string) => void }) => {
  const { can } = useAccess();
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
    <div className="flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto p-4">
      <PosFloor
        outlet={outlet}
        canOpen={can('pms.check.work') && outlet.active}
        opening={start.isPending}
        onPick={onPick}
        onOpen={(table) => setSeating({ table })}
      />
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

const Pos = ({ property }: { property: ActiveProperty }) => {
  const { outlet, query } = useOutletChoice(property.id);
  const { picked, pick } = usePicked();

  if (query.error) return <ErrorText error={query.error} />;

  if (query.isPending) return <Skeleton className="m-4 h-56" />;

  if (!outlet) return <NoOutlets />;

  return picked ? (
    <Order key={picked} outlet={outlet} checkId={picked} onBack={() => pick(null)} onPick={pick} />
  ) : (
    <Floor key={outlet.id} outlet={outlet} onPick={pick} />
  );
};

const KitchenLink = () => {
  const { t } = useTranslation('pms');
  const [params] = useSearchParams();
  const outlet = params.get('outlet');

  if (!useAccess().can('pms.kitchen.work')) return null;

  return (
    <Link
      to={`/pms/kitchen${outlet ? `?${new URLSearchParams({ outlet })}` : ''}`}
      className={buttonVariants({ variant: 'outline' })}
    >
      <IconToolsKitchen2 />
      {t('Kitchen')}
    </Link>
  );
};

/**
 * The hall on the floor, as its own floor plan for a manager to change: the one shown, else the
 * outlet's halls in Settings.
 */
const FloorPlanLink = () => {
  const { t } = useTranslation('pms');
  const [params] = useSearchParams();
  const hall = params.get('hall');
  const outlet = params.get('outlet');

  if (!useAccess().can('pms.hall.manage') || params.get(CHECK_QUERY)) return null;

  const to = hall
    ? hallPath(hall)
    : `/pms/settings/floor-plans${outlet ? `?${new URLSearchParams({ outlet })}` : ''}`;

  return (
    <Link to={to} className={buttonVariants({ variant: 'outline' })}>
      <IconPencil />
      {t('edit-floor', 'Edit floor plan')}
    </Link>
  );
};

/** The waiters' page: the outlet's floor, then a table's order and payment. */
export const PosPage = () => {
  const { t } = useTranslation('pms');
  const scope = useProperty();

  return (
    <ScopedPage
      scope={scope}
      fixed
      icon={IconCashRegister}
      crumbs={[{ label: t('Point of sale') }]}
      nav={scope.property && <OutletTabs propertyId={scope.property.id} />}
      actions={
        <>
          <FloorPlanLink />
          <KitchenLink />
          <FullScreenToggle />
        </>
      }
    >
      {(property) => <Pos key={property.id} property={property} />}
    </ScopedPage>
  );
};
