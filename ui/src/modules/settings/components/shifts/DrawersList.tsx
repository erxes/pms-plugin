import { IconCashRegister, IconPlus } from '@tabler/icons-react';
import { skipToken, useMutation, useQuery } from '@tanstack/react-query';
import { Badge, Button, Input, Skeleton, Switch, TextField } from 'erxes-ui';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Blank } from '~/components/Blank.tsx';
import { ErrorText } from '~/components/Page.tsx';
import { useAccess } from '~/lib/access.tsx';
import type { Outputs } from '~/lib/api.ts';
import { useAfterChange, useAfterSave } from '~/lib/mutate.ts';
import { orpc } from '~/orpc.ts';
import { Section } from '@/settings/components/form/Section.tsx';

type Drawer = Outputs['drawer']['list']['items'][number];

const DrawerLine = ({ drawer, disabled }: { drawer: Drawer; disabled: boolean }) => {
  const { t } = useTranslation('pms');
  const edit = useMutation(orpc.drawer.edit.mutationOptions(useAfterChange()));

  return (
    <li className="flex items-center justify-between gap-4 py-3">
      <div className="flex min-w-0 flex-1 items-center gap-2">
        <div className="min-w-0 flex-1">
          <TextField
            scope={`pms-drawers.${drawer.id}.name`}
            value={drawer.name}
            placeholder={t('Drawer name')}
            onSave={(next) => {
              const name = next.trim();

              if (name && name !== drawer.name) edit.mutate({ id: drawer.id, name });
            }}
          />
        </div>
        {drawer.openShift && <Badge variant="secondary">{t('Shift open')}</Badge>}
      </div>
      <Switch
        aria-label={t('drawer-on', '{{name}} in use', { name: drawer.name })}
        checked={drawer.active}
        disabled={disabled || edit.isPending}
        onCheckedChange={(active) => edit.mutate({ id: drawer.id, active })}
      />
    </li>
  );
};

const NewDrawer = ({ propertyId }: { propertyId: string }) => {
  const { t } = useTranslation('pms');
  const [name, setName] = useState('');
  const add = useMutation(orpc.drawer.add.mutationOptions(useAfterSave(() => setName(''))));

  return (
    <form
      className="flex flex-col gap-1"
      aria-label={t('New drawer')}
      onSubmit={(event) => {
        event.preventDefault();

        if (name.trim() && !add.isPending) add.mutate({ propertyId, name: name.trim() });
      }}
    >
      <div className="flex items-center gap-2">
        <Input
          className="min-w-0 flex-1"
          aria-label={t('Drawer name')}
          placeholder={t('drawer-name-example', 'Such as Front desk or Bar')}
          maxLength={200}
          value={name}
          onChange={(event) => {
            setName(event.target.value);
            add.reset();
          }}
        />
        <Button type="submit" size="sm" variant="outline" disabled={!name.trim() || add.isPending}>
          <IconPlus />
          {t('Add drawer')}
        </Button>
      </div>
      <ErrorText error={add.error} />
    </form>
  );
};

/**
 * Settings › Cash shifts › Cash drawers: the cash boxes staff open shifts on. A drawer turned off
 * keeps its past shifts and takes no new one.
 */
export const DrawersList = ({ propertyId }: { propertyId: string | undefined }) => {
  const { t } = useTranslation('pms');
  const { readOnly } = useAccess();

  const list = useQuery(
    orpc.drawer.list.queryOptions({ input: propertyId ? { propertyId } : skipToken }),
  );

  const drawers = list.data?.items ?? [];

  return (
    <Section
      id="shifts"
      title={t('Cash drawers')}
      description={t(
        'drawers-hint',
        'Each cash box at the property, such as the front desk’s or the bar’s. One shift at a time is open on each.',
      )}
    >
      <ErrorText error={list.error} />
      {list.isPending && !list.error && <Skeleton className="h-24 w-full" />}
      {list.data && drawers.length === 0 && (
        <Blank
          icon={IconCashRegister}
          title={t('no-drawers', 'No cash drawers')}
          hint={t('no-drawers-hint', 'Add the drawer staff count cash in, then open shifts on it.')}
        />
      )}
      {drawers.length > 0 && (
        <ul className="divide-y">
          {drawers.map((drawer) => (
            <DrawerLine key={drawer.id} drawer={drawer} disabled={readOnly} />
          ))}
        </ul>
      )}
      {propertyId && !readOnly && <NewDrawer propertyId={propertyId} />}
    </Section>
  );
};
