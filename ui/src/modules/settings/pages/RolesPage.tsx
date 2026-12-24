import { IconKey, IconShieldLock, IconTag, IconUsers } from '@tabler/icons-react';
import { useQuery } from '@tanstack/react-query';
import type { RecordTableColumnDef } from 'erxes-ui';
import { useOpenRecord } from 'erxes-ui';
import { useTranslation } from 'react-i18next';
import { AddButton, ListPage } from '~/components/ListPage.tsx';
import { column, CursorTable, moreColumn, NameCell, TextCell } from '~/components/RecordList.tsx';
import { FIELD_ICONS } from '~/lib/fieldIcons.ts';
import { RECORDS } from '~/lib/records.ts';
import { orpc } from '~/orpc.ts';
import { useRoles } from '@/settings/hooks/useStaff.ts';
import type { Role } from '@/settings/utils/staff.ts';

const TYPE = RECORDS.role.type;

type RoleRow = Role & { holders: number };

const useColumns = (onOpen: (id: string) => void): RecordTableColumnDef<RoleRow>[] => {
  const { t } = useTranslation('pms');

  return [
    moreColumn<RoleRow>(onOpen),
    column<RoleRow>('name', t('Name'), FIELD_ICONS.name, 240, (row) => (
      <NameCell onOpen={() => onOpen(row.id)}>{row.name}</NameCell>
    )),
    column<RoleRow>('kind', t('Kind'), IconTag, 140, (row) => (
      <TextCell>{row.presetKey ? t('Preset') : t('Own')}</TextCell>
    )),
    column<RoleRow>('rights', t('Rights'), IconKey, 100, (row) => (
      <TextCell align="end">{row.permissions.length}</TextCell>
    )),
    column<RoleRow>('holders', t('Staff'), IconUsers, 100, (row) => (
      <TextCell align="end">{row.holders}</TextCell>
    )),
  ];
};

/** Settings › Roles: the preset PMS roles and the organisation's own, each with what it grants. */
export const RolesPage = () => {
  const { t } = useTranslation('pms');
  const { open } = useOpenRecord();
  const roles = useRoles();
  const staff = useQuery(orpc.staff.list.queryOptions());
  const holders = Map.groupBy(staff.data?.items ?? [], (one) => one.roleId);

  const rows = (roles.data?.items ?? []).map((role) => ({
    ...role,
    holders: holders.get(role.id)?.length ?? 0,
  }));

  return (
    <ListPage
      icon={IconShieldLock}
      title={t('Roles')}
      allLabel={t('All roles')}
      recordType={TYPE}
      id="pms-roles"
      fields={[]}
      count={roles.data?.items.length}
      action={<AddButton recordType={TYPE}>{t('New role')}</AddButton>}
    >
      <CursorTable
        tableId="pms_roles"
        columns={useColumns((id) => open({ contentType: TYPE, contentId: id }))}
        rows={rows}
        loading={roles.isPending}
        error={roles.error ?? staff.error}
        records={t('records-roles', 'roles')}
        empty={{
          title: t('no-roles', 'No roles yet'),
          hint: t('no-roles-hint', 'Copy a preset or add a role, then give it to staff.'),
        }}
      />
    </ListPage>
  );
};
