import {
  IconAlertTriangle,
  IconChecks,
  IconPlayerPlay,
  IconChecklist,
  IconUserCheck,
} from '@tabler/icons-react';
import { skipToken, useMutation, useInfiniteQuery } from '@tanstack/react-query';
import { Badge, Button, Card, Skeleton } from 'erxes-ui';
import { type ReactNode, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { AreaEmpty } from '~/components/Blank.tsx';
import { DateTimeText } from '~/components/Cells.tsx';
import { Page, PageContent, ErrorText } from '~/components/Page.tsx';
import { RecordNotes } from '~/components/RecordNotes.tsx';
import { RefreshButton } from '~/components/RefreshButton.tsx';
import { StatusBadge } from '~/components/StatusBadge.tsx';
import { useAccess } from '~/lib/access.tsx';
import type { Outputs } from '~/lib/api.ts';
import { useLabel } from '~/lib/format.ts';
import { useAfterChange } from '~/lib/mutate.ts';
import { useProperty } from '~/lib/property.tsx';
import { orpc } from '~/orpc.ts';
import { CompleteForm, InspectForm, IssueForm } from '@/housekeeping/components/TaskForms.tsx';

type Mine = Outputs['housekeeping']['mine']['items'][number];

type Opened = 'complete' | 'inspect' | 'issue';

/** A button a thumb finds: full width on a phone, side by side on a wider screen. */
const BIG = 'h-12 flex-1 basis-36';

const Actions = ({ task, open }: { task: Mine; open: (form: Opened) => void }) => {
  const { t } = useTranslation('pms');
  const { can } = useAccess();
  const start = useMutation(orpc.housekeeping.start.mutationOptions(useAfterChange()));
  const complete = useMutation(orpc.housekeeping.complete.mutationOptions(useAfterChange()));
  const inspect = useMutation(orpc.housekeeping.inspect.mutationOptions(useAfterChange()));
  const working = task.status === 'open' || task.status === 'in_progress';
  const pending = start.isPending || complete.isPending || inspect.isPending;

  return (
    <div className="flex flex-wrap gap-2">
      {task.status === 'open' && can('pms.housekeeping.work') && (
        <Button
          size="lg"
          className={BIG}
          disabled={pending}
          onClick={() => start.mutate({ id: task.id })}
        >
          <IconPlayerPlay />
          {t('Start')}
        </Button>
      )}
      {working && can('pms.housekeeping.work') && (
        <Button
          size="lg"
          className={BIG}
          variant={task.status === 'in_progress' ? 'default' : 'secondary'}
          disabled={pending}
          onClick={() =>
            task.checklist.length ? open('complete') : complete.mutate({ id: task.id })
          }
        >
          <IconChecks />
          {t('Finish')}
        </Button>
      )}
      {task.status === 'awaiting_inspection' && can('pms.housekeeping.inspect') && (
        <>
          <Button
            size="lg"
            className={BIG}
            disabled={pending}
            onClick={() => inspect.mutate({ id: task.id, passed: true })}
          >
            <IconUserCheck />
            {t('Mark inspected')}
          </Button>
          <Button size="lg" className={BIG} variant="secondary" onClick={() => open('inspect')}>
            {t('Clean again')}
          </Button>
        </>
      )}
      {can('pms.housekeeping.work') && (
        <Button size="lg" className={BIG} variant="secondary" onClick={() => open('issue')}>
          <IconAlertTriangle />
          {t('Report a problem')}
        </Button>
      )}
    </div>
  );
};

const Row = ({ task }: { task: Mine }) => {
  const { t } = useTranslation('pms');
  const { can } = useAccess();
  const name = useLabel();

  const [opened, setOpened] = useState<Opened | null>(null);
  const done = () => setOpened(null);
  const ticked = task.checklist.filter((line) => line.done).length;

  const forms: Record<Opened, ReactNode> = {
    complete: <CompleteForm task={task} done={done} />,
    inspect: <InspectForm task={task} done={done} initialResult="fail" />,
    issue: <IssueForm task={task} done={done} />,
  };

  return (
    <div className="flex w-full min-w-0 flex-col gap-3 p-4">
      <div className="flex min-w-0 items-start justify-between gap-3">
        <div className="min-w-0">
          <h3 className="text-sm font-semibold wrap-anywhere">{name(task.type)}</h3>
          {task.dueAt && (
            <p className="text-sm text-muted-foreground">
              {t('cleaning-due-at', 'Due by')}{' '}
              <DateTimeText propertyId={task.propertyId} value={task.dueAt} />
            </p>
          )}
        </div>
        <div className="flex flex-wrap justify-end gap-1">
          <StatusBadge status={task.roomState} />
          {task.arrivingToday && <Badge variant="info">{t('Guest arrives today')}</Badge>}
          {task.assigneeId === null && <Badge variant="secondary">{t('Unassigned')}</Badge>}
          {task.priority !== 'normal' && <StatusBadge status={task.priority} />}
          <StatusBadge status={task.status} />
        </div>
      </div>
      {task.checklist.length > 0 && (
        <div className="text-sm text-muted-foreground">
          {t('checklist-progress', '{{ticked}} of {{total}} checked', {
            ticked,
            total: task.checklist.length,
          })}
        </div>
      )}
      {can('pms.housekeeping.view') && (
        <div className="-mx-3">
          <RecordNotes subject={{ type: 'housekeeping_task', id: task.id }} />
        </div>
      )}
      {task.notes && (
        <p className="text-sm wrap-anywhere">
          <span className="text-muted-foreground">{t('Work notes')}: </span>
          {task.notes}
        </p>
      )}
      {opened ? (
        <div className="rounded-lg border">{forms[opened]}</div>
      ) : (
        <Actions task={task} open={setOpened} />
      )}
    </div>
  );
};

/** Today's rooms for the signed-in member, sorted so the most pressing is on top. */
export const MyRoomsPage = () => {
  const { t } = useTranslation('pms');
  const { can } = useAccess();
  const scope = useProperty(can('pms.property.view'));
  const propertyId = scope.property?.id;

  const mine = useInfiniteQuery(
    orpc.housekeeping.mine.infiniteOptions({
      input: propertyId ? (cursor: string | undefined) => ({ propertyId, cursor }) : skipToken,
      initialPageParam: undefined,
      getNextPageParam: (page) => page.nextCursor ?? undefined,
      enabled: !scope.loading && !scope.error,
    }),
  );

  const items = mine.data?.pages.flatMap((page) => page.items) ?? [];
  const rooms = Map.groupBy(items, (task) => task.roomId);

  return (
    <Page
      icon={IconChecklist}
      crumbs={[{ label: t('My rooms') }]}
      actions={<RefreshButton queryKeys={[orpc.housekeeping.mine.key()]} />}
    >
      <PageContent>
        <ErrorText error={scope.error ?? mine.error} />
        {mine.isPending && <Skeleton className="h-24" />}
        {mine.isSuccess && !items.length && (
          <AreaEmpty
            icon={IconChecklist}
            title={t('Nothing to clean')}
            hint={t('Rooms given to you, and ones nobody has taken, show here for today.')}
          />
        )}
        {items.length > 0 && (
          <ul className="grid gap-3 md:grid-cols-2">
            {[...rooms].map(
              ([roomId, [first, ...rest]]) =>
                first && (
                  <li key={roomId}>
                    <Card className="min-w-0">
                      <header className="border-b bg-muted/40 px-4 py-3">
                        <h2 className="text-lg font-semibold tabular-nums">
                          {t('Room {{number}}', { number: first.roomNumber })}
                        </h2>
                        <p className="text-sm text-muted-foreground">
                          {first.roomTypeName} · {first.propertyName}
                        </p>
                      </header>
                      <ul className="divide-y">
                        {[first, ...rest].map((task) => (
                          <li key={task.id}>
                            <Row task={task} />
                          </li>
                        ))}
                      </ul>
                    </Card>
                  </li>
                ),
            )}
          </ul>
        )}
        {mine.hasNextPage && (
          <Button
            variant="outline"
            disabled={mine.isFetchingNextPage}
            onClick={() => void mine.fetchNextPage()}
          >
            {t('Show more')}
          </Button>
        )}
      </PageContent>
    </Page>
  );
};
