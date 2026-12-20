import { IconLayoutBoard, IconLayoutGrid } from '@tabler/icons-react';
import { Card, Skeleton, TabButton, ToggleGroup } from 'erxes-ui';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useSearchParams } from 'react-router-dom';
import { Money } from '~/components/Cells.tsx';
import { Figure, FigureGrid } from '~/components/Figures.tsx';
import { ErrorText } from '~/components/Page.tsx';
import { NoHalls, NoTables } from '@/restaurant/components/SetUp.tsx';
import { useHalls, useOpenChecks, useTables } from '@/restaurant/hooks/useRestaurant.ts';
import type { CheckListed, FloorTable, Hall, Outlet, OutletTable } from '@/restaurant/types.ts';
import { Area, BusyTile, FreeTile, WithoutATable } from './FloorTiles.tsx';
import { FloorPlan } from './FloorPlan.tsx';
import type { FloorActions } from './FloorTableMark.tsx';
import { QuickOrders } from './QuickOrders.tsx';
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
  title,
  tables,
  checks,
  actions,
  showHall = false,
}: {
  title: string;
  tables: OutletTable[];
  checks: CheckListed[];
  actions: FloorActions;
  showHall?: boolean;
}) => (
  <Area name={title} count={tables.length}>
    {tables.flatMap((table) => {
      const busy = checks.filter((check) => check.tableId === table.id);
      const label = showHall ? `${table.name} · ${table.hallName}` : table.name;

      if (!busy.length) {
        return [
          <FreeTile
            key={table.id}
            table={showHall ? { ...table, name: label } : table}
            disabled={!actions.canOpen || actions.opening}
            onOpen={() => actions.onOpen(table)}
          />,
        ];
      }

      return busy.map((check, index) => (
        <BusyTile
          key={check.id}
          label={index ? `${label} · ${check.number}` : label}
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

  return <HallTiles title={hall.name} tables={tables} checks={checks} actions={actions} />;
};

const TableResults = ({
  tables,
  checks,
  actions,
}: {
  tables: OutletTable[];
  checks: CheckListed[];
  actions: FloorActions;
}) => {
  const { t } = useTranslation('pms');

  return tables.length ? (
    <HallTiles
      title={t('pos-matching-tables', 'Matching tables')}
      tables={tables}
      checks={checks}
      actions={actions}
      showHall
    />
  ) : (
    <output className="text-sm text-muted-foreground">
      {t('pos-no-matching-tables', 'No table matches that number or name.')}
    </output>
  );
};

const openNumber = (
  found: OutletTable[],
  term: string,
  checks: CheckListed[],
  actions: FloorActions,
) => {
  const exact = found.filter((table) => table.name.toLowerCase() === term);
  const [table, another] = exact.length ? exact : found;

  if (!table || another) return;

  const [busy, second] = checks.filter((check) => check.tableId === table.id);

  if (busy && !second) actions.onPick(busy.id);

  if (!busy && actions.canOpen && !actions.opening) actions.onOpen(table);
};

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
  const tables = useTables(outlet.id);
  const halls = useHalls(outlet);
  const open = useOpenChecks(outlet);
  const [params, setParams] = useSearchParams();
  const [search, setSearch] = useState('');
  const checks = open.data?.items ?? [];
  const laid = tables.data ?? [];
  const all = halls.data ?? [];
  const hall = all.find((one) => one.id === params.get(HALL_QUERY)) ?? all[0];
  const view = params.get(VIEW_QUERY) === 'plan' ? 'plan' : 'list';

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
  const term = search.trim().toLowerCase();
  const found = term ? laid.filter((table) => table.name.toLowerCase().includes(term)) : [];

  return (
    <>
      <ErrorText error={tables.error ?? open.error ?? halls.error} />
      <QuickOrders
        outlet={outlet}
        hasTables={laid.length > 0}
        term={search}
        onSearch={setSearch}
        onSubmit={() => openNumber(found, term, checks, actions)}
        onPick={actions.onPick}
      />
      <FloorFigures outlet={outlet} tables={laid} checks={checks} />
      {term ? (
        <TableResults tables={found} checks={checks} actions={actions} />
      ) : (
        <>
          {all.length > 0 && (
            <FloorBar
              halls={all}
              hall={hall}
              view={view}
              onHall={(id) => set(HALL_QUERY, id)}
              onView={(next) => set(VIEW_QUERY, next)}
            />
          )}
          <HallArea
            outlet={outlet}
            hall={hall}
            view={view}
            tables={inHall}
            checks={checks}
            actions={actions}
          />
        </>
      )}
      <WithoutATable checks={elsewhere} actions={actions} />
    </>
  );
};
