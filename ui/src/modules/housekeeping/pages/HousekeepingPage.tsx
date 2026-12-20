import { IconSparkles } from '@tabler/icons-react';
import { useInfiniteQuery } from '@tanstack/react-query';
import {
  DisplayMenu,
  RecordTable,
  type RecordTableColumnDef,
  RecordTableInlineCell,
  type TListFilterField,
  useListDisplay,
  useOpenRecord,
} from 'erxes-ui';
import { useTranslation } from 'react-i18next';
import { AddButton, ListPage, totalOf } from '~/components/ListPage.tsx';
import {
  column,
  CursorTable,
  moreColumn,
  NameCell,
  StatusCell,
  TextCell,
} from '~/components/RecordList.tsx';
import { useAccess } from '~/lib/access.tsx';
import type { Task } from '~/lib/api.ts';
import { FIELD_ICONS } from '~/lib/fieldIcons.ts';
import { useLabel, useOptions } from '~/lib/format.ts';
import { usePropertyListParams } from '~/lib/property.tsx';
import { RECORDS } from '~/lib/records.ts';
import { MemberName } from '~/components/MemberField.tsx';
import { orpc } from '~/orpc.ts';
import { PRIORITIES, TASK_STATUSES, TASK_TYPES } from '@/housekeeping/constants/tasks.ts';
import { TaskBoard } from '@/housekeeping/components/TaskBoard.tsx';
import { TaskDeadline } from '@/housekeeping/components/TaskDeadline.tsx';
import { TasksCommandBar } from '@/housekeeping/components/TasksCommandBar.tsx';

const TYPE = RECORDS.housekeepingTask.type;

const LIST = 'pms-housekeeping';

const DISPLAYS = ['table', 'board'] as const;

const useFields = (): TListFilterField[] => {
  const { t } = useTranslation('pms');

  const options = useOptions();

  return [
    { path: 'subject.roomNumber', label: t('Room'), type: 'text', icon: FIELD_ICONS.room },
    {
      path: 'subject.type',
      label: t('Type'),
      type: 'select',
      icon: FIELD_ICONS.type,
      options: options(TASK_TYPES),
    },
    {
      path: 'subject.status',
      label: t('Status'),
      type: 'select',
      icon: FIELD_ICONS.status,
      options: options(TASK_STATUSES),
    },
    {
      path: 'subject.priority',
      label: t('Priority'),
      type: 'select',
      icon: FIELD_ICONS.priority,
      options: options(PRIORITIES),
    },
    { path: 'subject.assigneeId', label: t('Assignee'), type: 'member', icon: FIELD_ICONS.member },
    {
      path: 'subject.dueAt',
      label: t('cleaning-deadline', 'Cleaning deadline'),
      type: 'date',
      icon: FIELD_ICONS.date,
    },
    { path: 'subject.createdAt', label: t('Created'), type: 'date', icon: FIELD_ICONS.date },
  ];
};

const useColumns = (
  onOpen: (id: string) => void,
  selectable: boolean,
): RecordTableColumnDef<Task>[] => {
  const { t } = useTranslation('pms');
  const valueName = useLabel();

  return [
    ...(selectable ? [RecordTable.checkboxColumnOf<Task>()] : []),
    moreColumn<Task>(onOpen),
    column<Task>('name', t('Room'), FIELD_ICONS.room, 100, (row) => (
      <NameCell onOpen={() => onOpen(row.id)}>
        {t('Room {{number}}', { number: row.roomNumber })}
      </NameCell>
    )),
    column<Task>('type', t('Type'), FIELD_ICONS.type, 120, (row) => (
      <TextCell>{valueName(row.type)}</TextCell>
    )),
    column<Task>('priority', t('Priority'), FIELD_ICONS.priority, 100, (row) => (
      <StatusCell status={row.priority} />
    )),
    column<Task>('status', t('Status'), FIELD_ICONS.status, 130, (row) => (
      <StatusCell status={row.status} />
    )),
    column<Task>('assignee', t('Assignee'), FIELD_ICONS.member, 160, (row) => (
      <RecordTableInlineCell>
        <MemberName id={row.assigneeId} short />
      </RecordTableInlineCell>
    )),
    column<Task>(
      'due',
      t('cleaning-deadline', 'Cleaning deadline'),
      FIELD_ICONS.date,
      180,
      (row) => (
        <TextCell>
          <TaskDeadline task={row} />
        </TextCell>
      ),
    ),
    column<Task>('notes', t('Work notes'), FIELD_ICONS.note, 200, (row) => (
      <TextCell>{row.notes}</TextCell>
    )),
  ];
};

export const HousekeepingPage = () => {
  const { t } = useTranslation('pms');
  const { can } = useAccess();
  const { open } = useOpenRecord();
  const { filters, ready, scopeError } = usePropertyListParams();
  const [display] = useListDisplay(LIST, DISPLAYS);
  const onOpen = (id: string) => open({ contentType: TYPE, contentId: id });

  const tasks = useInfiniteQuery(
    orpc.housekeeping.list.infiniteOptions({
      input: (cursor: string | undefined) => ({ ...filters, cursor }),
      enabled: ready,
      initialPageParam: undefined,
      getNextPageParam: (page) => page.nextCursor ?? undefined,
    }),
  );

  const rows = tasks.data?.pages.flatMap((page) => page.items) ?? [];
  const manage = can('pms.housekeeping.manage');
  const columns = useColumns(onOpen, manage);

  return (
    <ListPage
      icon={IconSparkles}
      title={t('Housekeeping')}
      allLabel={t('All tasks')}
      recordType={TYPE}
      id={LIST}
      fields={useFields()}
      count={totalOf(tasks.data)}
      display={<DisplayMenu list={LIST} displays={DISPLAYS} />}
      action={
        can('pms.housekeeping.manage') && <AddButton recordType={TYPE}>{t('New task')}</AddButton>
      }
    >
      {display === 'board' ? (
        <TaskBoard filters={filters} enabled={ready} onOpen={onOpen} />
      ) : (
        <CursorTable
          tableId="pms_housekeeping"
          columns={columns}
          rows={rows}
          loading={tasks.isPending}
          error={scopeError ?? tasks.error}
          hasNextPage={tasks.hasNextPage}
          fetchNextPage={() => void tasks.fetchNextPage()}
          records={t('records-housekeeping-tasks', 'housekeeping tasks')}
          empty={{
            title: t('no-housekeeping', 'No open housekeeping tasks'),
            hint: t(
              'no-housekeeping-hint',
              'Each check-out adds a cleaning task for its room. Filter by status to see done and cancelled ones.',
            ),
          }}
        >
          {manage && <TasksCommandBar rows={rows} propertyId={filters.propertyId} />}
        </CursorTable>
      )}
    </ListPage>
  );
};
