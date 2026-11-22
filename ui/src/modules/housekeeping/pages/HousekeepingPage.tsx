import { IconSparkles } from '@tabler/icons-react';
import { useInfiniteQuery } from '@tanstack/react-query';
import {
  type RecordTableColumnDef,
  RecordTableInlineCell,
  type TListFilterField,
  useOpenRecord,
} from 'erxes-ui';
import { useTranslation } from 'react-i18next';
import { DateTimeText } from '~/components/Cells.tsx';
import { AddButton, ListPage } from '~/components/ListPage.tsx';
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

const TYPE = RECORDS.housekeepingTask.type;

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
    { path: 'subject.dueAt', label: t('Due'), type: 'date', icon: FIELD_ICONS.date },
    { path: 'subject.createdAt', label: t('Created'), type: 'date', icon: FIELD_ICONS.date },
  ];
};

const useColumns = (onOpen: (id: string) => void): RecordTableColumnDef<Task>[] => {
  const { t } = useTranslation('pms');
  const valueName = useLabel();

  return [
    moreColumn<Task>(onOpen),
    column<Task>('name', t('Room'), FIELD_ICONS.room, 140, (row) => (
      <NameCell onOpen={() => onOpen(row.id)}>
        {t('Room {{number}}', { number: row.roomNumber })}
      </NameCell>
    )),
    column<Task>('type', t('Type'), FIELD_ICONS.type, 130, (row) => (
      <TextCell>{valueName(row.type)}</TextCell>
    )),
    column<Task>('property', t('Property'), FIELD_ICONS.property, 180, (row) => (
      <TextCell>{row.propertyName}</TextCell>
    )),
    column<Task>('priority', t('Priority'), FIELD_ICONS.priority, 110, (row) => (
      <StatusCell status={row.priority} />
    )),
    column<Task>('status', t('Status'), FIELD_ICONS.status, 160, (row) => (
      <StatusCell status={row.status} />
    )),
    column<Task>('assignee', t('Assignee'), FIELD_ICONS.member, 200, (row) => (
      <RecordTableInlineCell>
        <MemberName id={row.assigneeId} />
      </RecordTableInlineCell>
    )),
    column<Task>('due', t('Due'), FIELD_ICONS.date, 230, (row) => (
      <TextCell>
        <DateTimeText propertyId={row.propertyId} value={row.dueAt} />
      </TextCell>
    )),
    column<Task>('notes', t('Notes'), FIELD_ICONS.note, 220, (row) => (
      <TextCell>{row.notes}</TextCell>
    )),
  ];
};

export const HousekeepingPage = () => {
  const { t } = useTranslation('pms');
  const { can } = useAccess();
  const { open } = useOpenRecord();
  const { filters, ready, scopeError } = usePropertyListParams();

  const tasks = useInfiniteQuery(
    orpc.housekeeping.list.infiniteOptions({
      input: (cursor: string | undefined) => ({ ...filters, cursor }),
      enabled: ready,
      initialPageParam: undefined,
      getNextPageParam: (page) => page.nextCursor ?? undefined,
    }),
  );

  const rows = tasks.data?.pages.flatMap((page) => page.items) ?? [];

  return (
    <ListPage
      icon={IconSparkles}
      title={t('Housekeeping')}
      allLabel={t('All tasks')}
      recordType={TYPE}
      id="pms-housekeeping"
      fields={useFields()}
      count={tasks.data ? rows.length : undefined}
      capped={tasks.hasNextPage}
      action={
        can('pms.housekeeping.manage') && <AddButton recordType={TYPE}>{t('New task')}</AddButton>
      }
    >
      <CursorTable
        tableId="pms_housekeeping"
        columns={useColumns((id) => open({ contentType: TYPE, contentId: id }))}
        rows={rows}
        loading={tasks.isPending}
        error={scopeError ?? tasks.error}
        hasNextPage={tasks.hasNextPage}
        fetchNextPage={() => void tasks.fetchNextPage()}
        records={t('records-housekeeping-tasks', 'housekeeping tasks')}
        empty={{
          title: t('no-housekeeping', 'No housekeeping tasks yet'),
          hint: t('no-housekeeping-hint', 'Each check-out adds a cleaning task for its room.'),
        }}
      />
    </ListPage>
  );
};
