import { IconCash } from '@tabler/icons-react';
import { useQuery } from '@tanstack/react-query';
import {
  buttonVariants,
  RecordTableInlineCell,
  type RecordTableColumnDef,
  type TListFilterField,
  useFormat,
  useOpenRecord,
} from 'erxes-ui';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';
import { AreaEmpty } from '~/components/Blank.tsx';
import { DateTimeText, Money } from '~/components/Cells.tsx';
import { AddButton, ListPage } from '~/components/ListPage.tsx';
import { MemberName } from '~/components/MemberField.tsx';
import { ScopedPage } from '~/components/Page.tsx';
import {
  column,
  CursorTable,
  moreColumn,
  NameCell,
  StatusCell,
  TextCell,
} from '~/components/RecordList.tsx';
import { useAccess } from '~/lib/access.tsx';
import { FIELD_ICONS } from '~/lib/fieldIcons.ts';
import {
  useHotelToday,
  useProperty,
  usePropertyCurrency,
  usePropertyListParams,
} from '~/lib/property.tsx';
import { useTillSettings } from '~/lib/settings.ts';
import { RECORDS } from '~/lib/records.ts';
import { orpc } from '~/orpc.ts';
import { Difference } from '@/shifts/components/CloseShiftPanel.tsx';
import { useCurrentShift } from '@/shifts/hooks/useShift.ts';
import type { Shift } from '@/shifts/types.ts';
import { SHIFT_FILTER, shiftQueryOf } from '@/shifts/utils/shiftFilter.ts';

const TYPE = RECORDS.shift.type;

const statusOf = (shift: Shift) => {
  if (shift.closedAt) return 'closed';

  return shift.overdue ? 'overdue' : 'open';
};

const useFields = (propertyId: string): TListFilterField[] => {
  const { t } = useTranslation('pms');

  const drawers = useQuery(
    orpc.drawer.list.queryOptions({ input: { propertyId }, enabled: propertyId !== '' }),
  );

  return [
    {
      path: SHIFT_FILTER.drawer,
      label: t('Cash drawer'),
      type: 'select',
      icon: FIELD_ICONS.name,
      options: (drawers.data?.items ?? []).map((drawer) => ({
        value: drawer.id,
        label: drawer.name,
      })),
    },
    { path: SHIFT_FILTER.member, label: t('Holder'), type: 'member', icon: FIELD_ICONS.member },
    { path: SHIFT_FILTER.opened, label: t('Opened'), type: 'date', icon: FIELD_ICONS.date },
  ];
};

const useColumns = (
  currency: string,
  onOpen: (id: string) => void,
): RecordTableColumnDef<Shift>[] => {
  const { t } = useTranslation('pms');

  return [
    moreColumn<Shift>(onOpen),
    column<Shift>('drawer', t('Cash drawer'), FIELD_ICONS.name, 160, (row) => (
      <NameCell onOpen={() => onOpen(row.id)}>{row.drawerName}</NameCell>
    )),
    column<Shift>('holder', t('Holder'), FIELD_ICONS.member, 150, (row) => (
      <RecordTableInlineCell>
        <MemberName id={row.holderId} />
      </RecordTableInlineCell>
    )),
    column<Shift>('status', t('Status'), FIELD_ICONS.status, 110, (row) => (
      <StatusCell status={statusOf(row)} />
    )),
    column<Shift>('period', t('Shift time'), FIELD_ICONS.time, 120, (row) => (
      <TextCell>{row.periodName}</TextCell>
    )),
    column<Shift>('openedAt', t('Opened'), FIELD_ICONS.date, 170, (row) => (
      <TextCell>
        <DateTimeText value={row.openedAt} propertyId={row.propertyId} />
      </TextCell>
    )),
    column<Shift>('closedAt', t('Closed'), FIELD_ICONS.date, 170, (row) => (
      <TextCell>
        <DateTimeText value={row.closedAt} propertyId={row.propertyId} />
      </TextCell>
    )),
    column<Shift>('expectedCash', t('Expected cash'), FIELD_ICONS.amount, 140, (row) => (
      <TextCell align="end">
        <Money amount={row.expectedCash} currency={currency} />
      </TextCell>
    )),
    column<Shift>('difference', t('Difference'), FIELD_ICONS.amount, 140, (row) => (
      <TextCell align="end">
        {row.closingCounted !== null && (
          <Difference
            amount={row.closingCounted - (row.closingExpected ?? 0)}
            currency={currency}
          />
        )}
      </TextCell>
    )),
  ];
};

const SHIFT_SETTINGS = '/pms/settings/shifts';

/**
 * The page while the property keeps no cash shifts. Settings refuses to turn them off while one
 * is open, so there is nothing to list and night audit finds none left open.
 */
const ShiftsOff = () => {
  const { t } = useTranslation('pms');
  const manages = useAccess().can('pms.settings.manage');

  return (
    <ScopedPage fixed scope={useProperty()} icon={IconCash} crumbs={[{ label: t('Cash shifts') }]}>
      {() => (
        <AreaEmpty
          icon={IconCash}
          title={t('shifts-off', 'This property keeps no cash shifts')}
          hint={
            manages
              ? t(
                  'shifts-off-hint',
                  'Turn them on in Settings to count each drawer’s cash shift by shift.',
                )
              : t('setup-ask-manager', 'A manager sets this up in Settings.')
          }
          action={
            manages && (
              <Link to={SHIFT_SETTINGS} className={buttonVariants({ variant: 'default' })}>
                {t('Open settings')}
              </Link>
            )
          }
        />
      )}
    </ScopedPage>
  );
};

/** The property's cash shifts, open and recent, by drawer, member and opening day. */
export const ShiftsPage = () => {
  const { filters } = usePropertyListParams();
  const settings = useTillSettings(filters.propertyId).data;

  return settings?.cashShifts === false ? <ShiftsOff /> : <ShiftList />;
};

const ShiftList = () => {
  const { t } = useTranslation('pms');
  const format = useFormat();
  const { open } = useOpenRecord();
  const { filters, ready, scopeError } = usePropertyListParams();
  const { propertyId } = filters;
  const currency = usePropertyCurrency(propertyId) ?? '';
  const query = shiftQueryOf(filters.filter, useHotelToday(propertyId));
  const [drawerId] = query.drawerIds.length === 1 ? query.drawerIds : [];
  const [holderId] = query.holderIds.length === 1 ? query.holderIds : [];
  const current = useCurrentShift(propertyId);

  const shifts = useQuery(
    orpc.shift.list.queryOptions({
      input: { propertyId, from: query.from, to: query.to, drawerId, holderId },
      enabled: ready,
    }),
  );

  const rows = (shifts.data?.items ?? []).filter(
    (shift) =>
      (query.drawerIds.length === 0 || query.drawerIds.includes(shift.drawerId)) &&
      (query.holderIds.length === 0 || query.holderIds.includes(shift.holderId)),
  );

  return (
    <ListPage
      icon={IconCash}
      title={t('Cash shifts')}
      allLabel={t('All shifts')}
      recordType={TYPE}
      id="pms-shifts"
      fields={useFields(propertyId)}
      count={shifts.data ? rows.length : undefined}
      action={
        current.data === null && (
          <AddButton recordType={TYPE} defaults={{ propertyId }}>
            {t('Open shift')}
          </AddButton>
        )
      }
    >
      <CursorTable
        tableId="pms_shifts"
        columns={useColumns(currency, (id) => open({ contentType: TYPE, contentId: id }))}
        rows={rows}
        loading={shifts.isPending}
        error={scopeError ?? shifts.error}
        records={t('records-shifts', 'shifts')}
        empty={{
          title: t('no-shifts', {
            defaultValue: 'No shifts opened {{from}} – {{to}}',
            from: format.date(`${query.from}T00:00:00`),
            to: format.date(`${query.to}T00:00:00`),
          }),
          hint: t('no-shifts-hint', 'A shift starts when a member opens it on a cash drawer.'),
        }}
      />
    </ListPage>
  );
};
