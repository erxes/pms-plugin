import { IconBuilding, IconChefHat, IconShieldLock, IconUserOff } from '@tabler/icons-react';
import { useMutation, useQuery } from '@tanstack/react-query';
import { Button, useConfirm } from 'erxes-ui';
import type { TRecordSlotProps } from 'erxes-ui';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import {
  DetailRow,
  DetailSection,
  PanelForm,
  PanelTitle,
  RowSelect,
  RowSwitch,
} from '~/components/Panel.tsx';
import { useConfirmLabels } from '~/lib/confirm.ts';
import { checked, text } from '~/lib/form.ts';
import { useAfterChange, useAfterSave } from '~/lib/mutate.ts';
import { orpc } from '~/orpc.ts';
import { useOutlets, useRoles, useStaff } from '@/settings/hooks/useStaff.ts';
import {
  EVERY_PROPERTY,
  NO_ROLE,
  OLD_RIGHTS,
  placePicked,
  placeShown,
  roleChange,
  roleShown,
  type StaffRow,
} from '@/settings/utils/staff.ts';
import type { Outlet } from '@/restaurant/types.ts';

const OUTLET = 'outlet:';

const useRow = (id: string) => {
  const staff = useStaff();

  return { ...staff, row: staff.rows.find((one) => one.id === id) };
};

export const StaffTitle = ({ contentId }: TRecordSlotProps) => {
  const { row, loading, error } = useRow(contentId);

  return (
    <PanelTitle loading={loading && !row} error={error}>
      {row?.name}
    </PanelTitle>
  );
};

const RemoveAccess = ({ row }: { row: StaffRow }) => {
  const { t } = useTranslation('pms');
  const { confirm } = useConfirm();
  const confirmLabels = useConfirmLabels();
  const remove = useMutation(orpc.staff.unassign.mutationOptions(useAfterChange()));

  return (
    <Button
      variant="outline"
      tone="destructive"
      className="self-start"
      disabled={remove.isPending}
      onClick={() =>
        void confirm({
          message: t('remove-staff', 'Take {{name}} off PMS? They keep their erxes account.', {
            name: row.name,
          }),
          options: confirmLabels,
        }).then(() => remove.mutate({ userId: row.id }))
      }
    >
      <IconUserOff />
      {t('Take off PMS')}
    </Button>
  );
};

const RoleSelect = ({ row }: { row: StaffRow }) => {
  const { t } = useTranslation('pms');
  const roles = useRoles();
  const items = roles.data?.items ?? [];
  const shown = roleShown(row);
  const old = shown === OLD_RIGHTS;

  return (
    <RowSelect
      label={t('PMS role')}
      icon={IconShieldLock}
      name="roleId"
      hint={
        old
          ? t(
              'staff-old-rights-hint',
              'They still work with the rights erxes gave them before PMS had roles. Save without changing this and they keep those rights in the property you pick.',
            )
          : undefined
      }
      options={[...(old ? [OLD_RIGHTS] : []), NO_ROLE, ...items.map((role) => role.id)]}
      names={{
        [OLD_RIGHTS]: t('Old rights from erxes'),
        [NO_ROLE]: t('No role'),
        ...Object.fromEntries(items.map((role) => [role.id, role.name])),
      }}
      loading={roles.isPending}
      defaultValue={shown}
    />
  );
};

/** A switch for each outlet the member may serve, named with its property when several show. */
const OutletSwitches = ({
  outlets,
  held,
  named,
}: {
  outlets: Outlet[];
  held: string[];
  named: boolean;
}) => {
  const { t } = useTranslation('pms');

  return (
    outlets.length > 0 && (
      <DetailSection title={t('Outlets')} icon={IconChefHat}>
        <p className="px-2 pb-1 text-sm text-muted-foreground">
          {t('staff-outlets-hint', 'None ticked: every outlet of the property.')}
        </p>
        {outlets.map((outlet) => (
          <RowSwitch
            key={outlet.id}
            label={named ? `${outlet.name}, ${outlet.propertyName}` : outlet.name}
            icon={IconChefHat}
            name={`${OUTLET}${outlet.id}`}
            defaultChecked={held.includes(outlet.id)}
          />
        ))}
      </DetailSection>
    )
  );
};

/** A member's PMS role, the property they work in (or every one) and the outlets they serve. */
const Edit = ({ row }: { row: StaffRow }) => {
  const { t } = useTranslation('pms');
  const properties = useQuery(orpc.property.list.queryOptions());
  const all = properties.data?.items ?? [];
  const outlets = useOutlets(all.map((property) => property.id));
  const [propertyId, setPropertyId] = useState(placeShown(row));
  const [asked, setAsked] = useState(false);
  const missing = asked && propertyId === '' ? { message: t('Pick a property') } : null;

  const shown = outlets.items.filter(
    (outlet) => propertyId === EVERY_PROPERTY || outlet.propertyId === propertyId,
  );

  const assign = useMutation(orpc.staff.assign.mutationOptions(useAfterSave()));

  return (
    <div className="flex flex-col gap-2">
      <PanelForm
        save={(form) => {
          const place = placePicked(text(form, 'propertyId'));

          setAsked(true);

          if (place === undefined) return undefined;

          return assign.mutateAsync({
            userId: row.id,
            roleId: roleChange(row, text(form, 'roleId')),
            propertyId: place,
            outletIds: shown
              .filter((outlet) => checked(form, `${OUTLET}${outlet.id}`))
              .map((outlet) => outlet.id),
          });
        }}
        // No outlet ticked means every outlet, so nothing is saved before the switches are here.
        pending={assign.isPending || !properties.data || !outlets.known}
        error={missing ?? assign.error ?? properties.error ?? outlets.error}
      >
        <RoleSelect row={row} />
        <RowSelect
          label={t('Property')}
          icon={IconBuilding}
          name="propertyId"
          required
          placeholder={t('Pick a property')}
          options={[EVERY_PROPERTY, ...all.map((property) => property.id)]}
          names={{
            [EVERY_PROPERTY]: t('Every property'),
            ...Object.fromEntries(all.map((property) => [property.id, property.name])),
          }}
          loading={properties.isPending}
          defaultValue={propertyId}
          onChange={setPropertyId}
        />
        <OutletSwitches
          outlets={shown}
          held={row.assignment?.outletIds ?? []}
          named={propertyId === EVERY_PROPERTY}
        />
      </PanelForm>
      {(row.assignment ?? row.waiting) && (
        <div className="px-3 pb-3">
          <RemoveAccess row={row} />
        </div>
      )}
    </div>
  );
};

/** The Detail tab: a manager's note, or the member's role and place to change. */
export const StaffDetail = ({ contentId }: TRecordSlotProps) => {
  const { t } = useTranslation('pms');
  const { row, loading } = useRow(contentId);

  if (!row)
    return loading ? null : (
      <DetailRow label={t('Member')} icon={IconUserOff}>
        —
      </DetailRow>
    );

  if (row.manager) {
    return (
      <DetailRow label={t('PMS role')} icon={IconShieldLock}>
        {t('staff-manager', 'Owners and admins have every right in every property.')}
      </DetailRow>
    );
  }

  return <Edit key={JSON.stringify([row.assignment, row.waiting])} row={row} />;
};
