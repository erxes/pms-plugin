import { zodResolver } from '@hookform/resolvers/zod';
import { IconAlertTriangle, IconSettings } from '@tabler/icons-react';
import { useMutation, useQuery } from '@tanstack/react-query';
import { Button, Empty, Form, Spinner, toast } from 'erxes-ui';
import { useState } from 'react';
import { useForm, useFormContext } from 'react-hook-form';
import { useTranslation } from 'react-i18next';
import { Page } from '~/components/Page.tsx';
import { useAccess } from '~/lib/access.tsx';
import type { Settings } from '~/lib/api.ts';
import { useAfterChange } from '~/lib/mutate.ts';
import { orpc } from '~/orpc.ts';
import { PolicyFields } from '@/rates/PolicyFields.tsx';
import { NumberRow, SelectRow, SwitchRow, TextRow } from './SettingsFields.tsx';
import {
  inputOf,
  NO_SHOW,
  OCCUPANCY,
  type SettingsValues,
  settingsSchema,
  valuesOf,
} from './settingsValues.ts';

const Numbering = () => {
  const { t } = useTranslation('pms');

  return (
    <Form.Section
      title={t('Numbering')}
      description={t('numbering-hint', 'The letters before each new number, like RS-000123.')}
    >
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
        <TextRow name="reservationPrefix" label={t('Reservation prefix')} maxLength={10} />
        <TextRow name="folioPrefix" label={t('Folio prefix')} maxLength={10} />
        <TextRow name="maintenancePrefix" label={t('Maintenance prefix')} maxLength={10} />
      </div>
    </Form.Section>
  );
};

const Stays = () => {
  const { t } = useTranslation('pms');

  return (
    <Form.Section
      title={t('Stays')}
      description={t('stays-hint', 'Defaults for every property. A property can set its own.')}
    >
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
        <TextRow name="checkInTime" label={t('Check-in time')} type="time" />
        <TextRow name="checkOutTime" label={t('Check-out time')} type="time" />
        <NumberRow
          name="holdMinutes"
          label={t('Hold minutes')}
          hint={t('hold-hint', 'How long a pending booking keeps its room.')}
        />
      </div>
      <SelectRow
        name="noShowCharge"
        label={t('No-show charge')}
        hint={t('no-show-hint', 'What a guest who never arrives is charged.')}
        options={NO_SHOW}
      />
      <SwitchRow
        name="settleAtCheckOut"
        label={t('Settle the folio at check-out')}
        hint={t('settle-hint', 'A guest with an unpaid balance cannot be checked out.')}
      />
    </Form.Section>
  );
};

const Tax = () => {
  const { t } = useTranslation('pms');

  return (
    <Form.Section title={t('Tax')}>
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
        <NumberRow name="taxPercent" label={t('Tax %')} step="0.01" />
      </div>
      <SwitchRow
        name="taxIncluded"
        label={t('Prices include tax')}
        hint={t('tax-included-hint', 'Off: tax is added on top of each price.')}
      />
    </Form.Section>
  );
};

const Rooms = () => {
  const { t } = useTranslation('pms');

  return (
    <Form.Section title={t('Rooms')}>
      <SwitchRow
        name="requireInspection"
        label={t('Inspect rooms after cleaning')}
        hint={t('inspection-hint', 'A cleaned room waits for an inspection before it is ready.')}
      />
      <SelectRow
        name="occupancyBase"
        label={t('Occupancy counts')}
        hint={t('occupancy-hint', 'The rooms that occupancy and RevPAR are measured against.')}
        options={OCCUPANCY}
        names={{ sellable: t('Sellable rooms'), all: t('All rooms') }}
      />
    </Form.Section>
  );
};

const Policy = ({ version }: { version: number }) => {
  const { t } = useTranslation('pms');
  const { control } = useFormContext<SettingsValues>();

  return (
    <Form.Section
      title={t('Default cancellation policy')}
      description={t(
        'policy-hint',
        'Cancelling this many days or fewer before arrival costs this share of the stay.',
      )}
    >
      <Form.Field
        control={control}
        name="cancellationPolicy"
        render={({ field }) => (
          <Form.Item>
            <PolicyFields
              key={version}
              tiers={field.value}
              disabled={field.disabled}
              onChange={field.onChange}
            />
            <Form.Message />
          </Form.Item>
        )}
      />
    </Form.Section>
  );
};

const SettingsForm = ({ settings }: { settings: Settings }) => {
  const { t } = useTranslation('pms');
  const { can } = useAccess();
  const editable = can('pms.settings.manage');
  const [version, setVersion] = useState(0);

  const form = useForm<SettingsValues>({
    resolver: zodResolver(settingsSchema(t)),
    defaultValues: valuesOf(settings),
    disabled: !editable,
  });

  const restart = (values?: SettingsValues) => {
    form.reset(values);
    setVersion((current) => current + 1);
  };

  const update = useMutation(
    orpc.settings.update.mutationOptions(
      useAfterChange<Settings>((saved) => {
        restart(valuesOf(saved));
        toast({ title: t('Saved') });
      }),
    ),
  );

  const submit = form.handleSubmit((values) => update.mutate(inputOf(values)));

  return (
    <Form {...form}>
      <form className="flex flex-col gap-4" noValidate onSubmit={(event) => void submit(event)}>
        <Numbering />
        <Stays />
        <Tax />
        <Rooms />
        <Policy version={version} />
        {editable && <Form.SaveBar saving={update.isPending} onDiscard={() => restart()} />}
      </form>
    </Form>
  );
};

export const SettingsPage = () => {
  const { t } = useTranslation('pms');
  const settings = useQuery(orpc.settings.get.queryOptions());

  return (
    <Page icon={IconSettings} crumbs={[{ label: t('Settings') }]}>
      {settings.data ? (
        <div className="mx-auto flex w-full max-w-3xl flex-col gap-4 p-6">
          <SettingsForm settings={settings.data} />
        </div>
      ) : settings.error ? (
        <Empty className="h-full">
          <Empty.Header>
            <Empty.Media variant="icon">
              <IconAlertTriangle />
            </Empty.Media>
            <Empty.Title>{t('settings-failed', 'Couldn’t load settings')}</Empty.Title>
            <Empty.Description>{settings.error.message}</Empty.Description>
          </Empty.Header>
          <Empty.Content>
            <Button onClick={() => void settings.refetch()} disabled={settings.isFetching}>
              {t('Retry')}
            </Button>
          </Empty.Content>
        </Empty>
      ) : (
        <div className="flex h-full items-center justify-center">
          <Spinner />
        </div>
      )}
    </Page>
  );
};
