import { orpc as core } from '@erxes/core-contract/client';
import { IconCheck, IconCopy, IconFileDescription, IconTrash } from '@tabler/icons-react';
import { useMutation, useQuery } from '@tanstack/react-query';
import { Button, useConfirm, useOpenRecord } from 'erxes-ui';
import type { TRecordDraftProps, TRecordSlotProps } from 'erxes-ui';
import { useTranslation } from 'react-i18next';
import { z } from 'zod';
import {
  DetailRow,
  DetailSection,
  Loaded,
  PanelForm,
  PanelTitle,
  RowInput,
  RowSwitch,
  RowTextarea,
} from '~/components/Panel.tsx';
import { useConfirmLabels } from '~/lib/confirm.ts';
import { FIELD_ICONS } from '~/lib/fieldIcons.ts';
import { checked, text } from '~/lib/form.ts';
import { useAfterChange, useAfterSave } from '~/lib/mutate.ts';
import { RECORDS } from '~/lib/records.ts';
import { orpc } from '~/orpc.ts';
import { useRoles } from '@/settings/hooks/useStaff.ts';
import { permissionAreas } from '@/settings/utils/permissions.ts';
import type { Role } from '@/settings/utils/staff.ts';

const RIGHT = 'right:';

/** The rights a PMS role may grant, by area, with their names from core's catalog. */
const useAreas = () => {
  const catalog = useQuery(core.roles.permissions.queryOptions());

  return { ...catalog, areas: permissionAreas(catalog.data?.data ?? []) };
};

const useRole = (id: string) => {
  const roles = useRoles();

  return { ...roles, role: roles.data?.items.find((one) => one.id === id) };
};

export const RoleTitle = ({ contentId }: TRecordSlotProps) => {
  const { role, isPending, error } = useRole(contentId);

  return (
    <PanelTitle loading={isPending} error={error}>
      {role?.name}
    </PanelTitle>
  );
};

/** A switch for each right, grouped by area; read only, it lists just the ones granted. */
const Rights = ({ granted, readOnly }: { granted: string[]; readOnly?: boolean }) => {
  const { t } = useTranslation('pms');
  const held = new Set(granted);

  return (
    <Loaded query={useAreas()}>
      {(catalog) =>
        permissionAreas(catalog.data).map((area) => {
          const shown = readOnly
            ? area.permissions.filter(({ action }) => held.has(action))
            : area.permissions;

          return (
            shown.length > 0 && (
              <DetailSection key={area.name} title={t(area.name)}>
                {shown.map((permission) =>
                  readOnly ? (
                    <DetailRow key={permission.action} label={t(permission.label)} icon={IconCheck}>
                      {t('Allowed')}
                    </DetailRow>
                  ) : (
                    <RowSwitch
                      key={permission.action}
                      label={t(permission.label)}
                      icon={IconCheck}
                      name={`${RIGHT}${permission.action}`}
                      defaultChecked={held.has(permission.action)}
                    />
                  ),
                )}
              </DetailSection>
            )
          );
        })
      }
    </Loaded>
  );
};

/** The rights ticked on a role's form. */
const useTicked = () => {
  const { areas } = useAreas();

  return (form: FormData) =>
    areas.flatMap((area) =>
      area.permissions
        .filter(({ action }) => checked(form, `${RIGHT}${action}`))
        .map(({ action }) => action),
    );
};

const Fields = ({ role }: { role?: Pick<Role, 'name' | 'description' | 'permissions'> }) => {
  const { t } = useTranslation('pms');

  return (
    <>
      <RowInput
        label={t('Name')}
        icon={FIELD_ICONS.name}
        name="name"
        required
        maxLength={100}
        defaultValue={role?.name}
        placeholder={t('New role, such as Night auditor')}
      />
      <RowTextarea
        label={t('Description')}
        icon={IconFileDescription}
        name="description"
        defaultValue={role?.description}
      />
      <Rights granted={role?.permissions ?? []} />
    </>
  );
};

const RemoveRole = ({ role }: { role: Role }) => {
  const { t } = useTranslation('pms');
  const { confirm } = useConfirm();
  const confirmLabels = useConfirmLabels();
  const remove = useMutation(orpc.role.remove.mutationOptions(useAfterChange()));

  return (
    <Button
      variant="outline"
      tone="destructive"
      className="self-start"
      disabled={remove.isPending}
      onClick={() =>
        void confirm({
          message: t('remove-role', 'Remove the role {{name}}?', { name: role.name }),
          options: confirmLabels,
        }).then(() => remove.mutate({ id: role.id }))
      }
    >
      <IconTrash />
      {t('Remove')}
    </Button>
  );
};

/** A preset: what it grants, to read, and a copy of it to change. */
const Preset = ({ role }: { role: Role }) => {
  const { t } = useTranslation('pms');
  const { openNew } = useOpenRecord();

  return (
    <div className="flex flex-col gap-2">
      <DetailRow label={t('Description')} icon={IconFileDescription}>
        {role.description}
      </DetailRow>
      <div className="px-3">
        <Button
          variant="outline"
          className="self-start"
          onClick={() => openNew(RECORDS.role.type, { copyOf: role.id })}
        >
          <IconCopy />
          {t('Copy to change')}
        </Button>
      </div>
      <Rights granted={role.permissions} readOnly />
    </div>
  );
};

const Edit = ({ role }: { role: Role }) => {
  const ticked = useTicked();
  const update = useMutation(orpc.role.update.mutationOptions(useAfterSave()));

  return (
    <div className="flex flex-col gap-2">
      <PanelForm
        save={(form) =>
          update.mutateAsync({
            id: role.id,
            name: text(form, 'name'),
            description: text(form, 'description'),
            permissions: ticked(form),
          })
        }
        pending={update.isPending}
        error={update.error}
      >
        <Fields role={role} />
      </PanelForm>
      <div className="px-3 pb-3">
        <RemoveRole role={role} />
      </div>
    </div>
  );
};

/** The Detail tab: a preset to read and copy, or the organisation's own role to change. */
export const RoleDetail = ({ contentId }: TRecordSlotProps) => (
  <Loaded query={useRoles()}>
    {({ items }) => {
      const role = items.find((one) => one.id === contentId);

      if (!role) return null;

      return role.presetKey ? (
        <Preset role={role} />
      ) : (
        <Edit key={JSON.stringify(role)} role={role} />
      );
    }}
  </Loaded>
);

const Defaults = z.object({ copyOf: z.string().optional() });

/** A new role of the organisation's own: blank, or a copy of another to change. */
export const RoleNew = ({ defaults, onCreated, onCancel }: TRecordDraftProps) => {
  const { t } = useTranslation('pms');
  const ticked = useTicked();
  const { role: source } = useRole(Defaults.safeParse(defaults).data?.copyOf ?? '');

  const create = useMutation(
    orpc.role.create.mutationOptions(useAfterSave((made) => onCreated(made.id))),
  );

  return (
    <PanelForm
      save={(form) => {
        create.mutate({
          name: text(form, 'name'),
          description: text(form, 'description'),
          permissions: ticked(form),
        });
      }}
      onCancel={onCancel}
      pending={create.isPending}
      error={create.error}
      submit={t('Add a role')}
    >
      <Fields
        key={source?.id}
        role={
          source && {
            ...source,
            name: t('role-copy', '{{name}}, copy', { name: source.name }),
          }
        }
      />
    </PanelForm>
  );
};
