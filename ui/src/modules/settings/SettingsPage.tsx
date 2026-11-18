import { zodResolver } from '@hookform/resolvers/zod';
import { IconAlertTriangle, IconSettings } from '@tabler/icons-react';
import { useMutation, useQuery } from '@tanstack/react-query';
import { Button, Empty, Form, Skeleton, toast } from 'erxes-ui';
import { useMemo, useState } from 'react';
import { useForm, useFormState } from 'react-hook-form';
import { useTranslation } from 'react-i18next';
import { Page } from '~/components/Page.tsx';
import type { Settings } from '~/lib/api.ts';
import { ErrorMessage } from '~/lib/errors.ts';
import { useAfterChange } from '~/lib/mutate.ts';
import { useSettings } from '~/lib/settings.ts';
import { orpc } from '~/orpc.ts';
import { SECTIONS } from './Section.tsx';
import { type SectionLink, SettingsNav } from './SettingsNav.tsx';
import {
  Arrivals,
  Cancellations,
  Housekeeping,
  Numbering,
  Reports,
  Tax,
  type Usage,
} from './SettingsSections.tsx';
import { Notifications } from './NotificationsSection.tsx';
import { Guests, Payments } from './SettingsLists.tsx';
import { inputOf, type SettingsValues, settingsSchema, valuesOf } from './settingsValues.ts';
import { useLeaveGuard } from './useLeaveGuard.ts';
import { WebsiteApi } from './WebsiteApi.tsx';

const LeaveGuard = () => {
  const { isDirty } = useFormState();

  useLeaveGuard(isDirty);

  return null;
};

const SettingsForm = ({ settings, usage }: { settings: Settings; usage: Usage | undefined }) => {
  const { t } = useTranslation('pms');
  const [version, setVersion] = useState(0);

  const form = useForm<SettingsValues>({
    resolver: zodResolver(settingsSchema(t)),
    defaultValues: valuesOf(settings),
  });

  const restart = (values?: SettingsValues) => {
    form.reset(values);
    setVersion((current) => current + 1);
  };

  const update = useMutation(
    orpc.settings.update.mutationOptions(
      useAfterChange<Settings>((saved) => {
        restart(valuesOf(saved));
        toast({ title: t('Settings saved') });
      }),
    ),
  );

  const submit = form.handleSubmit((values) => update.mutate(inputOf(values)));

  return (
    <Form {...form}>
      <form
        className="flex min-w-0 flex-col gap-4"
        noValidate
        onSubmit={(event) => void submit(event)}
      >
        <LeaveGuard />
        <Numbering usage={usage} />
        <Arrivals usage={usage} />
        <Guests />
        <Tax usage={usage} />
        <Payments />
        <Cancellations version={version} />
        <Housekeeping usage={usage} />
        <Reports />
        <Notifications />
        <Form.SaveBar saving={update.isPending} onDiscard={() => restart()} />
      </form>
    </Form>
  );
};

const Loading = () => (
  <div className="flex flex-col gap-4">
    <Skeleton className="h-40 w-full" />
    <Skeleton className="h-64 w-full" />
    <Skeleton className="h-44 w-full" />
  </div>
);

export const SettingsPage = () => {
  const { t } = useTranslation('pms');
  const settings = useSettings();
  const usage = useQuery(orpc.settings.usage.queryOptions());

  const sections = useMemo<SectionLink[]>(
    () => [
      { id: 'numbering', title: t('Numbering'), icon: SECTIONS.numbering },
      { id: 'arrivals', title: t('Arrivals and departures'), icon: SECTIONS.arrivals },
      { id: 'guests', title: t('Guests'), icon: SECTIONS.guests },
      { id: 'tax', title: t('Tax'), icon: SECTIONS.tax },
      { id: 'payments', title: t('Payments'), icon: SECTIONS.payments },
      { id: 'cancellations', title: t('Cancellations'), icon: SECTIONS.cancellations },
      { id: 'housekeeping', title: t('Housekeeping'), icon: SECTIONS.housekeeping },
      { id: 'reports', title: t('Reports'), icon: SECTIONS.reports },
      { id: 'notifications', title: t('Notifications'), icon: SECTIONS.notifications },
      { id: 'website', title: t('Website API'), icon: SECTIONS.website },
    ],
    [t],
  );

  if (settings.error && !settings.data) {
    return (
      <Page icon={IconSettings} crumbs={[{ label: t('Settings') }]}>
        <Empty className="flex-1">
          <Empty.Header>
            <Empty.Media variant="icon">
              <IconAlertTriangle />
            </Empty.Media>
            <Empty.Title>{t('settings-failed', 'Couldn’t load settings')}</Empty.Title>
            <Empty.Description>
              <ErrorMessage error={settings.error} />
            </Empty.Description>
          </Empty.Header>
          <Empty.Content>
            <Button onClick={() => void settings.refetch()} disabled={settings.isFetching}>
              {t('Retry')}
            </Button>
          </Empty.Content>
        </Empty>
      </Page>
    );
  }

  return (
    <Page icon={IconSettings} crumbs={[{ label: t('Settings') }]}>
      <div className="mx-auto grid w-full max-w-5xl grid-cols-1 gap-4 px-4 pb-6 sm:px-6 lg:grid-cols-4 lg:gap-8 lg:pt-6">
        <SettingsNav key={settings.data ? 'ready' : 'loading'} sections={sections} />
        <div className="flex min-w-0 flex-col gap-4 lg:col-span-3">
          <p className="text-sm text-muted-foreground">
            {t(
              'settings-intro',
              'How every property works. A property can set its own times, tax and inspection on its page.',
            )}
          </p>
          {settings.data ? (
            <>
              <SettingsForm settings={settings.data} usage={usage.data} />
              <WebsiteApi />
            </>
          ) : (
            <Loading />
          )}
        </div>
      </div>
    </Page>
  );
};
