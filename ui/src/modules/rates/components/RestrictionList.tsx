import { IconBroadcast, IconCalendarOff, IconTag } from '@tabler/icons-react';
import { useQuery } from '@tanstack/react-query';
import { RecordTable, type RecordTableColumnDef, useOpenRecord } from 'erxes-ui';
import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { AddButton } from '~/components/ListPage.tsx';
import { ScopedPage } from '~/components/Page.tsx';
import {
  column,
  CursorTable,
  ListPageContext,
  moreColumn,
  NameCell,
  TextCell,
} from '~/components/RecordList.tsx';
import { useAccess } from '~/lib/access.tsx';
import { FIELD_ICONS } from '~/lib/fieldIcons.ts';
import { useHotelToday, useProperty } from '~/lib/property.tsx';
import { useScopedProperty } from '~/lib/scopedProperty.ts';
import { RECORDS } from '~/lib/records.ts';
import { orpc } from '~/orpc.ts';
import { RateSections } from '@/rates/components/RateSections.tsx';
import { RestrictionRowActions } from '@/rates/components/RestrictionPanel.tsx';
import { RestrictionsCommandBar } from '@/rates/components/RestrictionsCommandBar.tsx';
import { RestrictionDates } from '@/rates/components/RestrictionDates.tsx';
import { useRestrictionChoices } from '@/rates/hooks/useRestrictionChoices.ts';
import { useRestrictionText } from '@/rates/hooks/useRestrictionText.ts';
import type { Restriction } from '@/rates/types/restriction.ts';

const TYPE = RECORDS.rateRestriction.type;

/** The property's restrictions that end today or later: the ones still in force. */
const useCurrent = (propertyId: string | undefined) => {
  const from = useHotelToday(propertyId);

  return useQuery(
    orpc.restriction.list.queryOptions({
      input: { propertyId: propertyId ?? '', from },
      enabled: Boolean(propertyId),
    }),
  );
};

const useColumns = (
  propertyId: string,
  onOpen: (id: string) => void,
  selectable: boolean,
): RecordTableColumnDef<Restriction>[] => {
  const { t } = useTranslation('pms');
  const { can } = useAccess();
  const text = useRestrictionText();
  const { roomTypes, ratePlans } = useRestrictionChoices(propertyId);
  const typeNames = new Map(roomTypes.map((type) => [type.id, type.name]));
  const planNames = new Map(ratePlans.map((plan) => [plan.id, plan.name]));

  return [
    ...(can('pms.rate.manage') ? [RecordTable.checkboxColumnOf<Restriction>()] : []),
    ...(selectable ? [RecordTable.checkboxColumnOf<Restriction>()] : []),
    moreColumn<Restriction>(onOpen, RestrictionRowActions),
    column<Restriction>('dates', t('Dates'), FIELD_ICONS.date, 180, (row) => (
      <NameCell onOpen={() => onOpen(row.id)}>
        <RestrictionDates restriction={row} />
      </NameCell>
    )),
    column<Restriction>('daysOfWeek', t('Weekdays'), FIELD_ICONS.date, 140, (row) => (
      <TextCell>{text.days(row.daysOfWeek)}</TextCell>
    )),
    column<Restriction>('rules', t('Restricts'), IconCalendarOff, 220, (row) => (
      <TextCell>{text.rules(row)}</TextCell>
    )),
    column<Restriction>('roomType', t('Room type'), FIELD_ICONS.roomType, 150, (row) => (
      <TextCell>{row.roomTypeId ? typeNames.get(row.roomTypeId) : t('All room types')}</TextCell>
    )),
    column<Restriction>('ratePlan', t('Rate plan'), FIELD_ICONS.ratePlan, 150, (row) => (
      <TextCell>{row.ratePlanId ? planNames.get(row.ratePlanId) : t('All rate plans')}</TextCell>
    )),
    column<Restriction>('appliesTo', t('Applies to'), IconBroadcast, 140, (row) => (
      <TextCell>{text.scopes[row.appliesTo]}</TextCell>
    )),
  ];
};

const RestrictionTable = ({
  list,
  action,
}: {
  list: ReturnType<typeof useCurrent>;
  action: ReactNode;
}) => {
  const { t } = useTranslation('pms');
  const { open } = useOpenRecord();
  const { id: propertyId } = useScopedProperty();
  const manage = useAccess().can('pms.rate.manage');
  const rows = list.data?.items ?? [];

  return (
    <ListPageContext value={{ icon: IconCalendarOff, action }}>
      <CursorTable
        tableId="pms_rate_restrictions"
        columns={useColumns(
          propertyId,
          (id) => open({ contentType: TYPE, contentId: id }),
          manage,
        )}
        rows={rows}
        loading={list.isPending}
        error={list.error}
        empty={{
          title: t('no-restrictions', 'No restrictions ahead'),
          hint: t(
            'no-restrictions-hint',
            'Stop selling a date, close it to arrivals or departures, or set a stay length for busy days.',
          ),
        }}
      >
        <RestrictionsCommandBar rows={list.data?.items ?? []} propertyId={propertyId} />
      </CursorTable>
    </ListPageContext>
  );
};

export const RestrictionList = () => {
  const { t } = useTranslation('pms');
  const { can } = useAccess();
  const scope = useProperty();
  const list = useCurrent(scope.property?.id);

  const action = can('pms.rate.manage') && (
    <AddButton recordType={TYPE}>{t('New restriction')}</AddButton>
  );

  return (
    <ScopedPage
      scope={scope}
      icon={IconTag}
      crumbs={[{ label: t('Rates') }]}
      nav={<RateSections active="restrictions" />}
      actions={list.data?.items.length === 0 ? undefined : action}
      fixed
    >
      {() => <RestrictionTable list={list} action={action} />}
    </ScopedPage>
  );
};
