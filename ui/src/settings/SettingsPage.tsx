import { IconSettings } from '@tabler/icons-react';
import { useMutation, useQuery } from '@tanstack/react-query';
import { toast } from 'erxes-ui';
import { useTranslation } from 'react-i18next';
import { FormInput, FormSelect, FormSwitch, SaveForm } from '../components/Forms.tsx';
import { ErrorText, Page, Section } from '../components/Page.tsx';
import type { Settings } from '../lib/api.ts';
import { checked, int, text } from '../lib/form.ts';
import { useAfterChange } from '../lib/mutate.ts';
import { orpc } from '../orpc.ts';
import { PolicyFields, policyOf } from '../rates/PolicyFields.tsx';

const NO_SHOW = ['none', 'first_night', 'full'] as const satisfies Settings['noShowCharge'][];

const OCCUPANCY = ['sellable', 'all'] as const satisfies Settings['occupancyBase'][];

const fieldsOf = (form: FormData) => ({
  reservationPrefix: text(form, 'reservationPrefix').toUpperCase(),
  folioPrefix: text(form, 'folioPrefix').toUpperCase(),
  maintenancePrefix: text(form, 'maintenancePrefix').toUpperCase(),
  holdMinutes: int(form, 'holdMinutes'),
  checkInTime: text(form, 'checkInTime'),
  checkOutTime: text(form, 'checkOutTime'),
  taxPercent: Number(text(form, 'taxPercent') || 0),
  taxIncluded: checked(form, 'taxIncluded'),
  requireInspection: checked(form, 'requireInspection'),
  settleAtCheckOut: checked(form, 'settleAtCheckOut'),
  noShowCharge: NO_SHOW.find((value) => value === text(form, 'noShowCharge')) ?? 'first_night',
  occupancyBase: OCCUPANCY.find((value) => value === text(form, 'occupancyBase')) ?? 'sellable',
  cancellationPolicy: policyOf(form),
});

const Numbering = ({ settings }: { settings: Settings }) => {
  const { t } = useTranslation('pms');

  return (
    <Section title={t('Numbering')}>
      <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
        <FormInput
          label={t('Reservation prefix')}
          name="reservationPrefix"
          required
          maxLength={10}
          defaultValue={settings.reservationPrefix}
        />
        <FormInput
          label={t('Folio prefix')}
          name="folioPrefix"
          required
          maxLength={10}
          defaultValue={settings.folioPrefix}
        />
        <FormInput
          label={t('Maintenance prefix')}
          name="maintenancePrefix"
          required
          maxLength={10}
          defaultValue={settings.maintenancePrefix}
        />
      </div>
    </Section>
  );
};

const Times = ({ settings }: { settings: Settings }) => {
  const { t } = useTranslation('pms');

  return (
    <div className="grid grid-cols-1 gap-4 md:grid-cols-4">
      <FormInput
        label={t('Check-in time')}
        name="checkInTime"
        type="time"
        required
        defaultValue={settings.checkInTime}
      />
      <FormInput
        label={t('Check-out time')}
        name="checkOutTime"
        type="time"
        required
        defaultValue={settings.checkOutTime}
      />
      <FormInput
        label={t('Hold minutes')}
        name="holdMinutes"
        type="number"
        min={1}
        required
        defaultValue={settings.holdMinutes}
      />
      <FormInput
        label={t('Tax %')}
        name="taxPercent"
        type="number"
        min={0}
        max={100}
        step="0.01"
        defaultValue={settings.taxPercent}
      />
    </div>
  );
};

const Rules = ({ settings }: { settings: Settings }) => {
  const { t } = useTranslation('pms');

  return (
    <Section title={t('Rules')}>
      <Times settings={settings} />
      <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
        <FormSelect
          label={t('No-show charge')}
          name="noShowCharge"
          options={NO_SHOW}
          defaultValue={settings.noShowCharge}
        />
        <FormSelect
          label={t('Occupancy counts')}
          name="occupancyBase"
          options={OCCUPANCY}
          names={{ sellable: t('Sellable rooms'), all: t('All rooms') }}
          defaultValue={settings.occupancyBase}
        />
      </div>
      <FormSwitch
        label={t('Prices include tax')}
        name="taxIncluded"
        defaultChecked={settings.taxIncluded}
      />
      <FormSwitch
        label={t('Inspect rooms after cleaning')}
        name="requireInspection"
        defaultChecked={settings.requireInspection}
      />
      <FormSwitch
        label={t('Settle the folio at check-out')}
        name="settleAtCheckOut"
        defaultChecked={settings.settleAtCheckOut}
      />
    </Section>
  );
};

const SettingsForm = ({ settings }: { settings: Settings }) => {
  const { t } = useTranslation('pms');
  const saved = useAfterChange(() => toast({ title: t('Saved') }));
  const update = useMutation(orpc.settings.update.mutationOptions(saved));

  return (
    <SaveForm
      save={(form) => update.mutate(fieldsOf(form))}
      error={update.error}
      pending={update.isPending}
    >
      <Numbering settings={settings} />
      <Rules settings={settings} />
      <Section title={t('Default cancellation policy')}>
        <PolicyFields tiers={settings.cancellationPolicy} />
      </Section>
    </SaveForm>
  );
};

export const SettingsPage = () => {
  const { t } = useTranslation('pms');
  const settings = useQuery(orpc.settings.get.queryOptions());

  return (
    <Page icon={IconSettings} crumbs={[{ label: t('Settings') }]}>
      <div className="flex max-w-3xl flex-col gap-4 p-4">
        <ErrorText error={settings.error} />
        {settings.data && <SettingsForm settings={settings.data} />}
      </div>
    </Page>
  );
};
