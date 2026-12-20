import { AUDIT_ACTIONS, AUDIT_ORIGINS, AUDITED_RECORDS } from '@pms/api/audit-records';
import { IconHistory } from '@tabler/icons-react';
import { useInfiniteQuery } from '@tanstack/react-query';
import type { RecordTableColumnDef, TListFilterField } from 'erxes-ui';
import { useTranslation } from 'react-i18next';
import { DateTimeText } from '~/components/Cells.tsx';
import { ListPage, totalOf } from '~/components/ListPage.tsx';
import { MemberName } from '~/components/MemberField.tsx';
import { column, CursorTable, TextCell } from '~/components/RecordList.tsx';
import { FIELD_ICONS } from '~/lib/fieldIcons.ts';
import { usePropertyListParams } from '~/lib/property.tsx';
import { orpc } from '~/orpc.ts';
import { AuditChanges } from '@/audit/components/AuditChanges.tsx';
import { AuditRecord } from '@/audit/components/AuditRecord.tsx';
import type { AuditEntry } from '@/audit/components/changeLines.ts';

const TYPE = 'pms:audit_entry';

const useColumns = (): RecordTableColumnDef<AuditEntry>[] => {
  const { t } = useTranslation('pms');

  const actions: Record<AuditEntry['action'], string> = {
    created: t('audit-created', 'Created'),
    updated: t('audit-updated', 'Changed'),
    deleted: t('audit-deleted', 'Removed'),
  };

  return [
    column<AuditEntry>('createdAt', t('When'), FIELD_ICONS.date, 200, (entry) => (
      <TextCell>
        <DateTimeText propertyId={entry.propertyId ?? undefined} value={entry.createdAt} />
      </TextCell>
    )),
    column<AuditEntry>('actorId', t('Who'), FIELD_ICONS.member, 160, (entry) => (
      <TextCell>
        {entry.actorId ? <MemberName id={entry.actorId} /> : t('audit-system', 'System')}
      </TextCell>
    )),
    column<AuditEntry>('record', t('audit-record', 'Record'), FIELD_ICONS.type, 160, (entry) => (
      <TextCell>
        <AuditRecord entry={entry} />
      </TextCell>
    )),
    column<AuditEntry>('action', t('Action'), FIELD_ICONS.status, 120, (entry) => (
      <TextCell>{actions[entry.action]}</TextCell>
    )),
    column<AuditEntry>('changes', t('Before and after'), FIELD_ICONS.name, 320, (entry) => (
      <TextCell>
        <AuditChanges entry={entry} />
      </TextCell>
    )),
    column<AuditEntry>('origin', t('From'), FIELD_ICONS.code, 160, (entry) => (
      <TextCell>{t(`audit-origin-${entry.origin}`, entry.origin)}</TextCell>
    )),
  ];
};

const useFields = (): TListFilterField[] => {
  const { t } = useTranslation('pms');

  const options = (values: readonly string[], prefix: string) =>
    values.map((value) => ({ value, label: t(`${prefix}-${value}`, value) }));

  return [
    {
      path: 'subject.recordType',
      label: t('audit-record', 'Record'),
      type: 'select',
      icon: FIELD_ICONS.type,
      options: options(AUDITED_RECORDS, 'audit-record'),
    },
    {
      path: 'subject.action',
      label: t('Action'),
      type: 'select',
      icon: FIELD_ICONS.status,
      options: options(AUDIT_ACTIONS, 'audit'),
    },
    { path: 'subject.actorId', label: t('Who'), type: 'member', icon: FIELD_ICONS.member },
    {
      path: 'subject.origin',
      label: t('From'),
      type: 'select',
      icon: FIELD_ICONS.code,
      options: options(AUDIT_ORIGINS, 'audit-origin'),
    },
    { path: 'subject.createdAt', label: t('When'), type: 'date', icon: FIELD_ICONS.date },
  ];
};

export const AuditPage = () => {
  const { t } = useTranslation('pms');
  const { filters, ready, scopeError } = usePropertyListParams();

  const entries = useInfiniteQuery(
    orpc.audit.list.infiniteOptions({
      input: (cursor: string | undefined) => ({ ...filters, cursor }),
      enabled: ready,
      initialPageParam: undefined,
      getNextPageParam: (page) => page.nextCursor ?? undefined,
    }),
  );

  const rows = entries.data?.pages.flatMap((page) => page.items) ?? [];

  return (
    <ListPage
      icon={IconHistory}
      title={t('Audit log')}
      allLabel={t('All changes')}
      recordType={TYPE}
      id="pms-audit"
      fields={useFields()}
      count={totalOf(entries.data)}
    >
      <CursorTable
        tableId="pms_audit"
        columns={useColumns()}
        rows={rows}
        loading={entries.isPending}
        error={scopeError ?? entries.error}
        hasNextPage={entries.hasNextPage}
        fetchNextPage={() => void entries.fetchNextPage()}
        records={t('records-audit', 'changes')}
        empty={{
          title: t('no-audit', 'No changes yet'),
          hint: t(
            'no-audit-hint',
            'Recording started with this release, so earlier changes are not here. From now on every change to reservations, stays, folios, rates, rooms and settings shows here, with who made it and each field before and after.',
          ),
        }}
      />
    </ListPage>
  );
};
