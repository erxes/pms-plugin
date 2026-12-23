import {
  IconArrowLeft,
  IconCashRegister,
  IconMaximize,
  IconMinimize,
  IconPencil,
  IconToolsKitchen2,
} from '@tabler/icons-react';
import { useMutation } from '@tanstack/react-query';
import { Button, buttonVariants, Skeleton } from 'erxes-ui';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link, useSearchParams } from 'react-router-dom';
import { type ActiveProperty, ErrorText, PageBody, ScopedPage } from '~/components/Page.tsx';
import { useAccess } from '~/lib/access.tsx';
import { useAfterChange } from '~/lib/mutate.ts';
import { useProperty } from '~/lib/property.tsx';
import { orpc } from '~/orpc.ts';
import { hallPath } from '@/restaurant/components/OutletHalls.tsx';
import { CoversDialog } from '@/restaurant/components/pos/CoversDialog.tsx';
import { PosFloor } from '@/restaurant/components/pos/PosFloor.tsx';
import { PosRegister } from '@/restaurant/components/pos/PosRegister.tsx';
import { NoOutlets } from '@/restaurant/components/SetUp.tsx';
import { OutletTabs } from '@/restaurant/components/screen/Screen.tsx';
import { useRegisterFullscreen } from '@/restaurant/hooks/useRegisterFullscreen.ts';
import { CHECK_QUERY, useOutletChoice } from '@/restaurant/hooks/useOutletChoice.ts';
import { ShiftBar } from '@/shifts/components/ShiftBar.tsx';
import type { FloorTable, Outlet } from '@/restaurant/types.ts';

/** The check on the screen, kept in the address so a reload stays on it. */
const usePicked = () => {
  const [params, setParams] = useSearchParams();

  const pick = (id: string | null) =>
    setParams((now) => {
      if (id) now.set(CHECK_QUERY, id);
      else now.delete(CHECK_QUERY);

      now.delete('posView');

      return now;
    });

  const tables = params.get('posView') === 'tables';

  const showTables = (show: boolean) =>
    setParams((now) => {
      if (show) now.set('posView', 'tables');
      else now.delete('posView');

      return now;
    });

  return { picked: params.get(CHECK_QUERY) ?? '', tables, pick, showTables };
};

const Floor = ({
  outlet,
  onPick,
  onBack,
}: {
  outlet: Outlet;
  onPick: (id: string) => void;
  onBack: () => void;
}) => {
  const { t } = useTranslation('pms');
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
    <PageBody width="full" className="min-h-0 flex-1 overflow-y-auto">
      <Button variant="outline" className="self-start" onClick={onBack}>
        <IconArrowLeft />
        {t('pos-back-to-register', 'Back to the register')}
      </Button>
      <PosFloor
        outlet={outlet}
        canOpen={!readOnly && can('pms.check.work') && outlet.active}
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
    </PageBody>
  );
};

const Pos = ({ property }: { property: ActiveProperty }) => {
  const { outlet, query } = useOutletChoice(property.id);
  const { picked, pick, tables, showTables } = usePicked();

  if (query.error) return <ErrorText error={query.error} />;

  if (query.isPending) return <Skeleton className="m-4 h-56" />;

  if (!outlet) return <NoOutlets />;

  return tables ? (
    <Floor key={outlet.id} outlet={outlet} onPick={pick} onBack={() => showTables(false)} />
  ) : (
    <PosRegister
      key={outlet.id}
      outlet={outlet}
      checkId={picked}
      onPick={pick}
      onNew={() => pick(null)}
      onTables={() => showTables(true)}
    />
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

  if (!useAccess().can('pms.hall.manage') || params.get('posView') !== 'tables') return null;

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

const FullRegisterHeader = ({
  property,
  onExit,
}: {
  property: ActiveProperty;
  onExit: () => void;
}) => {
  const { t } = useTranslation('pms');
  const { outlet } = useOutletChoice(property.id);

  return (
    <header className="flex shrink-0 flex-wrap items-center gap-3 border-b px-4 py-2">
      <h1 className="flex min-w-0 flex-1 items-center gap-2 text-sm font-semibold">
        <IconCashRegister className="size-4 shrink-0" aria-hidden />
        <span className="truncate">{outlet?.name ?? property.name}</span>
      </h1>
      <OutletTabs propertyId={property.id} />
      <FloorPlanLink />
      <KitchenLink />
      <Button variant="ghost" size="sm" onClick={onExit}>
        <IconMinimize />
        {t('Exit full screen')}
      </Button>
    </header>
  );
};

/** The waiters' page: the outlet's floor, then a table's order and payment. */
export const PosPage = () => {
  const { t } = useTranslation('pms');
  const scope = useProperty();
  const { full, enter, leave, resume } = useRegisterFullscreen();

  return (
    <ScopedPage
      scope={scope}
      fixed
      icon={IconCashRegister}
      crumbs={[{ label: t('Point of sale') }]}
      nav={scope.property && <OutletTabs propertyId={scope.property.id} />}
      actions={
        <>
          {scope.property && (
            <ShiftBar propertyId={scope.property.id} currency={scope.property.currency} />
          )}
          <FloorPlanLink />
          <KitchenLink />
          <Button type="button" variant="outline" onClick={enter}>
            <IconMaximize />
            {t('Full screen')}
          </Button>
        </>
      }
    >
      {(property) => (
        <section
          aria-label={t('Point of sale')}
          className={
            full
              ? 'fixed inset-0 z-40 flex min-h-0 flex-col bg-background'
              : 'flex min-h-0 flex-1 flex-col'
          }
          onPointerDownCapture={resume}
        >
          {full && <FullRegisterHeader property={property} onExit={leave} />}
          <Pos key={property.id} property={property} />
        </section>
      )}
    </ScopedPage>
  );
};
