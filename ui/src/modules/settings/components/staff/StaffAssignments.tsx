import { memberQueries, orpc as core } from '@erxes/core-contract/client';
import { IconUsers } from '@tabler/icons-react';
import { useMutation, useQuery } from '@tanstack/react-query';
import { Badge, Select, Skeleton } from 'erxes-ui';
import { useTranslation } from 'react-i18next';
import { Blank } from '~/components/Blank.tsx';
import { ErrorText } from '~/components/Page.tsx';
import { useAccess } from '~/lib/access.tsx';
import { useAfterChange } from '~/lib/mutate.ts';
import { orpc } from '~/orpc.ts';
import { Section } from '@/settings/components/form/Section.tsx';
import { type StaffRow, staffRows } from '@/settings/utils/staff.ts';

/** The Select's value for "works in no property". */
const NONE = 'none';

/** Core's roles may number in the dozens; one page of members who work in every property. */
const EVERY_PROPERTY = { permission: 'pms.property.all', limit: 100 } as const;

const StaffLine = ({
  row,
  properties,
  disabled,
  onAssign,
}: {
  row: StaffRow;
  properties: { id: string; name: string }[];
  disabled: boolean;
  onAssign: (propertyId: string | null) => void;
}) => {
  const { t } = useTranslation('pms');

  const nameOf = (value: string) =>
    properties.find((property) => property.id === value)?.name ?? t('No property');

  return (
    <li className="flex flex-col gap-2 py-3 sm:flex-row sm:items-center sm:justify-between">
      <div className="flex min-w-0 items-center gap-2">
        <span className="truncate text-sm font-medium">{row.name}</span>
        {row.role && <Badge variant="secondary">{row.role}</Badge>}
      </div>
      {row.access === 'all' ? (
        <div className="flex flex-col sm:items-end">
          <span className="text-sm">{t('Every property')}</span>
          <span className="text-xs text-muted-foreground">
            {t(
              'staff-every-property-hint',
              'Their role works in every property. Change it in roles.',
            )}
          </span>
        </div>
      ) : (
        <Select
          value={row.propertyId ?? NONE}
          disabled={disabled}
          onValueChange={(value) => onAssign(value === NONE || !value ? null : value)}
        >
          <Select.Trigger
            className="w-full sm:w-56"
            aria-label={t('staff-property-of', 'Property of {{name}}', { name: row.name })}
          >
            <Select.Value>{(value: string) => nameOf(value)}</Select.Value>
          </Select.Trigger>
          <Select.Content>
            <Select.Item value={NONE}>{t('No property')}</Select.Item>
            {properties.map((property) => (
              <Select.Item key={property.id} value={property.id}>
                {property.name}
              </Select.Item>
            ))}
          </Select.Content>
        </Select>
      )}
    </li>
  );
};

/** Settings › Staff: the one property each member works in, saved as soon as it is picked. */
export const StaffAssignments = () => {
  const { t } = useTranslation('pms');
  const { readOnly } = useAccess();
  const members = useQuery(memberQueries.team);
  const everyProperty = useQuery(core.users.list.queryOptions({ input: EVERY_PROPERTY }));
  const assignments = useQuery(orpc.staff.list.queryOptions());
  const properties = useQuery(orpc.property.list.queryOptions());
  const assign = useMutation(orpc.staff.assign.mutationOptions(useAfterChange()));

  const queries = [members, everyProperty, assignments, properties];
  const error = queries.find((query) => query.error)?.error;
  const loading = queries.some((query) => query.isPending);

  const active = (properties.data?.items ?? []).filter((property) => property.status === 'active');

  const rows = staffRows(
    members.data?.data ?? [],
    assignments.data?.items ?? [],
    new Set(everyProperty.data?.data.map((user) => user.id)),
  );

  return (
    <Section
      id="staff"
      title={t('Staff')}
      description={t(
        'staff-description',
        'Pick the one property each member works in. A member with no property sees no property’s records.',
      )}
    >
      <ErrorText error={error} />
      {loading && !error && (
        <div className="flex flex-col gap-2">
          <Skeleton className="h-10 w-full" />
          <Skeleton className="h-10 w-full" />
          <Skeleton className="h-10 w-full" />
        </div>
      )}
      {!loading && !error && rows.length === 0 && (
        <Blank
          icon={IconUsers}
          title={t('staff-empty', 'No team members yet')}
          hint={t('staff-empty-hint', 'Invite members in core’s Settings › Team members.')}
        />
      )}
      {!loading && !error && rows.length > 0 && (
        <ul className="divide-y">
          {rows.map((row) => (
            <StaffLine
              key={row.userId}
              row={row}
              properties={active}
              disabled={readOnly || assign.isPending}
              onAssign={(propertyId) => assign.mutate({ userId: row.userId, propertyId })}
            />
          ))}
        </ul>
      )}
    </Section>
  );
};
