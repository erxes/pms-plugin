import { IconBuilding, IconChefHat, IconShieldLock, IconUsers } from '@tabler/icons-react';
import type { RecordTableColumnDef } from 'erxes-ui';
import { useOpenRecord } from 'erxes-ui';
import { useTranslation } from 'react-i18next';
import { ListPage } from '~/components/ListPage.tsx';
import { column, CursorTable, moreColumn, NameCell, TextCell } from '~/components/RecordList.tsx';
import { FIELD_ICONS } from '~/lib/fieldIcons.ts';
import { RECORDS } from '~/lib/records.ts';
import { useStaff } from '@/settings/hooks/useStaff.ts';
import type { StaffRow } from '@/settings/utils/staff.ts';

const TYPE = RECORDS.staff.type;

/** What a row's role, property and outlets read as, managers and members with no place included. */
const useCells = () => {
  const { t } = useTranslation('pms');

  return {
    role: (row: StaffRow) => {
      if (row.manager) return t('Every right');

      return row.role ?? (row.waiting ? t('Old rights from erxes') : '—');
    },
    property: (row: StaffRow) => {
      if (row.manager || (row.assignment && !row.assignment.propertyId)) {
        return t('Every property');
      }

      return row.property ?? '—';
    },
    outlets: (row: StaffRow) => {
      if (!row.manager && !row.assignment) return '—';

      return row.outlets.length > 0 ? row.outlets.join(', ') : t('Every outlet');
    },
  };
};

const useColumns = (onOpen: (id: string) => void): RecordTableColumnDef<StaffRow>[] => {
  const { t } = useTranslation('pms');
  const cells = useCells();

  return [
    moreColumn<StaffRow>(onOpen),
    column<StaffRow>('member', t('Member'), FIELD_ICONS.name, 240, (row) => (
      <NameCell onOpen={() => onOpen(row.id)}>{row.name}</NameCell>
    )),
    column<StaffRow>('role', t('PMS role'), IconShieldLock, 200, (row) => (
      <TextCell>{cells.role(row)}</TextCell>
    )),
    column<StaffRow>('outlets', t('Outlets'), IconChefHat, 220, (row) => (
      <TextCell>{cells.outlets(row)}</TextCell>
    )),
    column<StaffRow>('property', t('Property'), IconBuilding, 200, (row) => (
      <TextCell>{cells.property(row)}</TextCell>
    )),
  ];
};

/** Settings › Staff: each member of the organisation with their PMS role and where they work. */
export const StaffPage = () => {
  const { t } = useTranslation('pms');
  const { open } = useOpenRecord();
  const { members, rows, error, loading } = useStaff();

  return (
    <ListPage
      icon={IconUsers}
      title={t('Staff')}
      allLabel={t('All staff')}
      recordType={TYPE}
      id="pms-staff"
      fields={[]}
      count={rows.length}
    >
      <CursorTable
        tableId="pms_staff"
        columns={useColumns((id) => open({ contentType: TYPE, contentId: id }))}
        rows={rows}
        loading={loading}
        error={error}
        hasNextPage={members.hasNextPage}
        fetchNextPage={() => void members.fetchNextPage()}
        records={t('records-staff', 'members')}
        empty={{
          title: t('no-staff', 'No members yet'),
          hint: t('no-staff-hint', 'Invite people to erxes, then give each a PMS role here.'),
        }}
      />
    </ListPage>
  );
};
