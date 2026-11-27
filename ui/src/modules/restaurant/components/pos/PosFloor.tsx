import { IconLayoutBoard, IconLayoutGrid, IconPaperBag } from '@tabler/icons-react';
import { Card, Skeleton, TabButton, ToggleGroup } from 'erxes-ui';
import { useTranslation } from 'react-i18next';
import { useSearchParams } from 'react-router-dom';
import { Money } from '~/components/Cells.tsx';
import { Figure, FigureGrid } from '~/components/Figures.tsx';
import { ErrorText } from '~/components/Page.tsx';
import { NoHalls, NoTables } from '@/restaurant/components/SetUp.tsx';
import { useHalls, useOpenChecks, useTables } from '@/restaurant/hooks/useRestaurant.ts';
import type { CheckListed, FloorTable, Hall, Outlet, OutletTable } from '@/restaurant/types.ts';
import { Area, BusyTile, FreeTile, TILE } from './FloorTiles.tsx';
import { FloorPlan } from './FloorPlan.tsx';
import type { FloorActions } from './FloorTableMark.tsx';
import { Legend } from './floorTones.tsx';

/** The floor in four numbers: tables taken and free, what is open and what waits at the pass. */
const FloorFigures = ({
  outlet,
  tables,
  checks,
}: {
  outlet: Outlet;
  tables: OutletTable[];
  checks: CheckListed[];
}) => {
  const { t } = useTranslation('pms');
  const taken = new Set(checks.map((check) => check.tableId));
  const free = tables.filter((table) => !taken.has(table.id)).length;
  const covers = checks.reduce((sum, check) => sum + (check.covers ?? 0), 0);
  const ready = checks.reduce((sum, check) => sum + check.ready, 0);
  const total = checks.reduce((sum, check) => sum + check.total, 0);

  return (
    <Card>
      <FigureGrid className="grid-cols-2 sm:grid-cols-4">
        <Figure
          label={t('Tables taken')}
          value={`${tables.length - free} / ${tables.length}`}
          hint={t('{{count}} free', { count: free })}
        />
        <Figure label={t('Covers')} value={covers} />
        <Figure
          label={t('Open checks')}
          value={checks.length}
          hint={<Money amount={total} currency={outlet.currency} />}
        />
        <Figure
          label={t('Ready at the pass')}
          value={ready}
          tone={ready > 0 ? 'warning' : 'default'}
        />
      </FigureGrid>
    </Card>
  );
};

const HALL_QUERY = 'hall';
const VIEW_QUERY = 'floor';

type View = 'plan' | 'list';

/** The halls as tabs, what the colours mean, and the plan or the tiles. */
const FloorBar = ({
  halls,
  hall,
  view,
  onHall,
  onView,
}: {
  halls: Hall[];
  hall: Hall | undefined;
  view: View;
  onHall: (id: string) => void;
  onView: (view: View) => void;
}) => {
  const { t } = useTranslation('pms');

  return (
    <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
      {halls.length > 1 && (
        <nav aria-label={t('Halls')} className="flex flex-wrap items-center gap-1">
          {halls.map((one) => (
            <TabButton
              key={one.id}
              active={one.id === hall?.id}
              aria-pressed={one.id === hall?.id}
              onClick={() => onHall(one.id)}
            >
              {one.name}
            </TabButton>
          ))}
        </nav>
      )}
      {view === 'plan' && <Legend />}
      <ToggleGroup
        aria-label={t('floor-view', 'Show the floor as')}
        variant="outline"
        size="sm"
        className="ml-auto"
        value={[view]}
        onValueChange={([next]) => {
          if (next === 'plan' || next === 'list') onView(next);
        }}
      >
        <ToggleGroup.Item value="plan">
          <IconLayoutBoard />
          {t('Floor plan')}
        </ToggleGroup.Item>
        <ToggleGroup.Item value="list">
          <IconLayoutGrid />
          {t('Tiles')}
        </ToggleGroup.Item>
      </ToggleGroup>
    </div>
  );
};

/** A hall's tables as tiles: a free one opens a check, a taken one shows each of its checks. */
const HallTiles = ({
  hall,
  tables,
  checks,
  actions,
}: {
  hall: Hall;
  tables: OutletTable[];
  checks: CheckListed[];
  actions: FloorActions;
}) => (
  <Area name={hall.name} count={tables.length}>
    {tables.flatMap((table) => {
      const busy = checks.filter((check) => check.tableId === table.id);

      if (!busy.length) {
        return [
          <FreeTile
            key={table.id}
            table={table}
            disabled={!actions.canOpen || actions.opening}
            onOpen={() => actions.onOpen(table)}
          />,
        ];
      }

      return busy.map((check, index) => (
        <BusyTile
          key={check.id}
          label={index ? `${table.name} · ${check.number}` : table.name}
          check={check}
          onPick={() => actions.onPick(check.id)}
        />
      ));
    })}
  </Area>
);

/** The hall picked, as its plan or its tables as tiles, or what is missing to seat guests. */
const HallArea = ({
  outlet,
  hall,
  view,
  tables,
  checks,
  actions,
}: {
  outlet: Outlet;
  hall: Hall | undefined;
  view: View;
  tables: OutletTable[];
  checks: CheckListed[];
  actions: FloorActions;
}) => {
  const { t } = useTranslation('pms');

  if (!hall) {
    return (
      <NoHalls
        hint={t(
          'pos-no-halls',
          'Draw a hall and its tables to seat guests. Takeaway still opens below.',
        )}
      />
    );
  }

  if (view === 'plan') {
    return <FloorPlan outlet={outlet} hall={hall} checks={checks} actions={actions} />;
  }

  if (!tables.length) return <NoTables hall={hall} />;

  return <HallTiles hall={hall} tables={tables} checks={checks} actions={actions} />;
};

/**
 * The outlet's floor, hall by hall: its plan, or its tables as tiles. A free table opens a check
 * at a tap, a taken one shows its check: what it is at, how long it has sat, and what waits at
 * the pass or still has to go to the kitchen. Checks without a table sit below.
 */
export const PosFloor = ({
  outlet,
  canOpen,
  opening,
  onPick,
  onOpen,
}: {
  outlet: Outlet;
  canOpen: boolean;
  opening: boolean;
  onPick: (checkId: string) => void;
  onOpen: (table: FloorTable | null) => void;
}) => {
  const { t } = useTranslation('pms');
  const tables = useTables(outlet.id);
  const halls = useHalls(outlet.id);
  const open = useOpenChecks(outlet.id);
  const [params, setParams] = useSearchParams();
  const checks = open.data?.items ?? [];
  const laid = tables.data ?? [];
  const all = halls.data ?? [];
  const hall = all.find((one) => one.id === params.get(HALL_QUERY)) ?? all[0];
  const view = params.get(VIEW_QUERY) === 'list' ? 'list' : 'plan';

  if (tables.isPending || open.isPending || halls.isPending) return <Skeleton className="h-64" />;

  const set = (key: string, value: string) =>
    setParams((now) => {
      now.set(key, value);

      return now;
    });

  const laidOut = new Set(laid.map((table) => table.id));
  const elsewhere = checks.filter((check) => !check.tableId || !laidOut.has(check.tableId));
  const inHall = laid.filter((table) => table.hallId === hall?.id);
  const actions = { canOpen, opening, onPick, onOpen };

  return (
    <>
      <ErrorText error={tables.error ?? open.error ?? halls.error} />
      <FloorFigures outlet={outlet} tables={laid} checks={checks} />
      <FloorBar
        halls={all}
        hall={hall}
        view={view}
        onHall={(id) => set(HALL_QUERY, id)}
        onView={(next) => set(VIEW_QUERY, next)}
      />
      <HallArea
        outlet={outlet}
        hall={hall}
        view={view}
        tables={inHall}
        checks={checks}
        actions={actions}
      />
      <Area name={t('Without a table')} count={elsewhere.length}>
        {elsewhere.map((check) => (
          <BusyTile
            key={check.id}
            label={check.tableName || check.number}
            check={check}
            onPick={() => onPick(check.id)}
          />
        ))}
        {canOpen && (
          <button
            type="button"
            className={`${TILE} items-center justify-center border-dashed bg-background text-muted-foreground hover:bg-accent`}
            disabled={opening}
            onClick={() => onOpen(null)}
          >
            <IconPaperBag className="size-5" aria-hidden />
            {t('Takeaway or counter')}
          </button>
        )}
      </Area>
    </>
  );
};
