import { useInfiniteQuery } from '@tanstack/react-query';
import { Button, Collapsible, Skeleton } from 'erxes-ui';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { DRAWER_REFRESH_MS } from '@/drawer/constants.ts';
import type { Shift } from '@/drawer/types.ts';
import { ErrorText } from '~/components/Page.tsx';
import { useScopedProperty } from '~/lib/scopedProperty.ts';
import { orpc } from '~/orpc.ts';
import { DrawerMembers } from './DrawerMembers.tsx';
import { MovementList } from './DrawerMovements.tsx';

const HistoryPages = ({ shift }: { shift: Shift }) => {
  const { t } = useTranslation('pms');
  const { id: propertyId } = useScopedProperty();

  const history = useInfiniteQuery(
    orpc.drawer.movements.infiniteOptions({
      input: (cursor: string | undefined) => ({ propertyId, shiftId: shift.id, cursor }),
      initialPageParam: undefined,
      refetchOnMount: 'always',
      refetchInterval: shift.acceptedAt ? false : DRAWER_REFRESH_MS,
      getNextPageParam: (page) => page.nextCursor ?? undefined,
    }),
  );

  const pages = history.data?.pages ?? [];
  const rows = pages.flatMap((page) => page.items);

  return (
    <div className="space-y-2">
      <ErrorText
        error={history.error}
        onRetry={() =>
          void (history.isFetchNextPageError ? history.fetchNextPage() : history.refetch())
        }
        retrying={history.isFetching}
      />
      {history.isPending && <Skeleton className="h-16" />}
      {history.data && !rows.length && (
        <p className="text-sm text-muted-foreground">{t('No cash movements in this shift')}</p>
      )}
      {rows.length > 0 && (
        <DrawerMembers members={pages.flatMap((page) => page.members)}>
          <MovementList entries={rows} showPhase />
        </DrawerMembers>
      )}
      {history.hasNextPage && (
        <Button
          type="button"
          size="sm"
          variant="outline"
          disabled={history.isFetching}
          onClick={() => void history.fetchNextPage()}
        >
          {t('Show more')}
        </Button>
      )}
    </div>
  );
};

export const MovementHistory = ({ shift }: { shift: Shift }) => {
  const { t } = useTranslation('pms');
  const [open, setOpen] = useState(false);

  return (
    <Collapsible open={open} onOpenChange={setOpen}>
      <Collapsible.Trigger render={<Button type="button" variant="ghost" size="sm" />}>
        <Collapsible.TriggerIcon aria-hidden />
        {t('Cash movements')}
      </Collapsible.Trigger>
      <Collapsible.Panel>{open && <HistoryPages shift={shift} />}</Collapsible.Panel>
    </Collapsible>
  );
};
