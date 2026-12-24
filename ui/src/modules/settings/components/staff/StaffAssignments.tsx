import { IconUsers } from '@tabler/icons-react';
import { useMutation } from '@tanstack/react-query';
import { Badge, Button, Select, Skeleton } from 'erxes-ui';
import { useTranslation } from 'react-i18next';
import { Blank } from '~/components/Blank.tsx';
import { ErrorText } from '~/components/Page.tsx';
import { useAccess } from '~/lib/access.tsx';
import { useAfterChange } from '~/lib/mutate.ts';
import { orpc } from '~/orpc.ts';
import { Section } from '@/settings/components/form/Section.tsx';
import { useStaff } from '@/settings/hooks/useStaff.ts';
import type { StaffRow } from '@/settings/utils/staff.ts';

/** The Select's value for "works in no property". */
const NONE = 'none';

const StaffLine = ({
  row,
  properties,
  disabled,
  onAssign,
}: {
  row: StaffRow;
  properties: { id: string; name: string; status: string }[];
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
        {row.role && (
          <Badge variant="secondary" translate="no">
            {t(row.role)}
          </Badge>
        )}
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
            {properties
              .filter((property) => property.status === 'active')
              .map((property) => (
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

  const { members, rows, properties, error, loading } = useStaff();
  const assign = useMutation(orpc.staff.assign.mutationOptions(useAfterChange()));
  const unassign = useMutation(orpc.staff.unassign.mutationOptions(useAfterChange()));

  return (
    <Section
      id="permissions"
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
              properties={properties}
              disabled={readOnly || assign.isPending || unassign.isPending}
              onAssign={(propertyId) =>
                propertyId === null
                  ? unassign.mutate({ userId: row.userId })
                  : assign.mutate({ userId: row.userId, propertyId })
              }
            />
          ))}
        </ul>
      )}
      {members.hasNextPage && (
        <Button
          variant="outline"
          disabled={members.isFetchingNextPage}
          onClick={() => void members.fetchNextPage()}
        >
          {t('Show more')}
        </Button>
      )}
    </Section>
  );
};
