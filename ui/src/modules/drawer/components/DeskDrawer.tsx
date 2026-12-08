import { IconCashRegister } from '@tabler/icons-react';
import { useQuery } from '@tanstack/react-query';
import { Button, Collapsible, Skeleton } from 'erxes-ui';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { DRAWER_REFRESH_MS } from '@/drawer/constants.ts';
import type { CashEntry, CountEntry, Drawer, Shift } from '@/drawer/types.ts';
import { Group } from '~/components/Figures.tsx';
import { ErrorText } from '~/components/Page.tsx';
import { RefreshButton } from '~/components/RefreshButton.tsx';
import { useAccess } from '~/lib/access.tsx';
import { useScopedProperty } from '~/lib/scopedProperty.ts';
import { orpc } from '~/orpc.ts';
import { DrawerCashEntry } from './DrawerCashEntry.tsx';
import { DrawerCount } from './DrawerCount.tsx';
import { DrawerMembers } from './DrawerMembers.tsx';
import { DrawerMovements } from './DrawerMovements.tsx';
import { MovementHistory } from './MovementHistory.tsx';
import { ShiftFacts, ShiftState } from './ShiftFacts.tsx';

const PreviousHandover = ({ shift }: { shift: Shift }) => {
  const { t } = useTranslation('pms');
  const [open, setOpen] = useState(false);

  return (
    <Collapsible open={open} onOpenChange={setOpen}>
      <div className="space-y-2 border-t pt-2">
        {!open && shift.note && (
          <p className="text-sm wrap-anywhere whitespace-pre-wrap">
            <span className="font-medium">{t('Note from the previous shift')}</span> · {shift.note}
          </p>
        )}
        <Collapsible.Trigger render={<Button type="button" size="sm" variant="ghost" />}>
          <Collapsible.TriggerIcon aria-hidden />
          {t('Previous shift handover')}
        </Collapsible.Trigger>
        <Collapsible.Panel>
          <ShiftFacts shift={shift} />
          <MovementHistory shift={shift} />
        </Collapsible.Panel>
      </div>
    </Collapsible>
  );
};

const DrawerActions = ({ drawer }: { drawer: Drawer }) => {
  const { t } = useTranslation('pms');
  const { can, readOnly } = useAccess();
  const work = can('pms.drawer.work');
  const [entry, setEntry] = useState<CashEntry | CountEntry | null>(null);
  const done = () => setEntry(null);
  const shift = drawer.shift;

  if (readOnly) return null;

  if (entry) {
    return 'shift' in entry ? (
      <DrawerCount entry={entry} drawer={drawer} done={done} />
    ) : (
      <DrawerCashEntry entry={entry} drawer={drawer} work={work} done={done} />
    );
  }

  if (!shift) {
    return (
      work && (
        <Button size="sm" onClick={() => setEntry({ kind: 'open' })}>
          {t('Take shift')}
        </Button>
      )
    );
  }

  return (
    <div className="flex flex-wrap items-center gap-2">
      {drawer.canSubmit && (
        <Button
          size="sm"
          onClick={() => setEntry({ kind: 'submit', shift, override: drawer.canOverride })}
        >
          {drawer.canOverride ? t('Hand over for the holder') : t('Hand over shift')}
        </Button>
      )}
      {drawer.canAccept && (
        <Button size="sm" onClick={() => setEntry({ kind: 'accept', shift, override: false })}>
          {t('Take shift')}
        </Button>
      )}
      {work && (
        <>
          <Button
            size="sm"
            variant="outline"
            onClick={() => setEntry({ kind: 'add', shiftId: shift.id })}
          >
            {t('Add cash')}
          </Button>
          <Button
            size="sm"
            variant="outline"
            onClick={() => setEntry({ kind: 'remove', shiftId: shift.id })}
          >
            {t('Remove cash')}
          </Button>
        </>
      )}
    </div>
  );
};

export const DeskDrawer = () => {
  const { t } = useTranslation('pms');
  const { id: propertyId } = useScopedProperty();

  const current = useQuery(
    orpc.drawer.current.queryOptions({ input: { propertyId }, refetchInterval: DRAWER_REFRESH_MS }),
  );

  const drawer = current.data;

  return (
    <Group
      title={t('Front desk cash drawer')}
      icon={IconCashRegister}
      actions={
        <RefreshButton queryKeys={[orpc.drawer.current.key(), orpc.drawer.movements.key()]} />
      }
    >
      <ErrorText error={current.error} />
      {current.isPending && <Skeleton className="h-16" />}
      {drawer && (
        <DrawerMembers members={drawer.members}>
          <div className="space-y-3 p-4">
            {drawer.shift ? (
              <>
                <ShiftState shift={drawer.shift} />
                <ShiftFacts shift={drawer.shift} />
                <DrawerMovements
                  entries={drawer.movements}
                  title={t('Cash movements between shifts')}
                />
                {drawer.moreMovements && (
                  <p className="text-xs text-muted-foreground">
                    {t(
                      'drawer-recent-movements',
                      'Showing the latest {{count}}. Open Cash movements for earlier entries.',
                      {
                        count: drawer.movements.length,
                      },
                    )}
                  </p>
                )}
                <MovementHistory key={drawer.shift.id} shift={drawer.shift} />
              </>
            ) : (
              <p className="text-sm text-muted-foreground">
                {t('drawer-first-opening', 'Start the first shift with the cash in the drawer.')}
              </p>
            )}
            <DrawerActions drawer={drawer} />
            {!drawer.shift?.submittedAt && drawer.previous && (
              <PreviousHandover key={drawer.previous.id} shift={drawer.previous} />
            )}
          </div>
        </DrawerMembers>
      )}
    </Group>
  );
};
