import { zodResolver } from '@hookform/resolvers/zod';
import { useMutation } from '@tanstack/react-query';
import { Form, toast } from 'erxes-ui';
import { useState } from 'react';
import { useForm, useFormState } from 'react-hook-form';
import { useTranslation } from 'react-i18next';
import { useNavigate, useParams } from 'react-router-dom';
import type { Settings } from '~/lib/api.ts';
import { useAfterChange } from '~/lib/mutate.ts';
import { orpc } from '~/orpc.ts';
import { Notifications } from '@/settings/notifications/NotificationsSection.tsx';
import { sectionOf } from '@/settings/sections.ts';
import { Guests, Payments } from './SettingsLists.tsx';
import {
  Arrivals,
  Cancellations,
  Housekeeping,
  Numbering,
  Reports,
  Tax,
  type Usage,
} from './SettingsSections.tsx';
import { inputOf, type SettingsValues, settingsSchema, valuesOf } from './settingsValues.ts';
import { useLeaveGuard } from './useLeaveGuard.ts';

const LeaveGuard = () => {
  const { isDirty } = useFormState();

  useLeaveGuard(isDirty);

  return null;
};

/**
 * Discard and Save, on the pages the form saves. A page that saves at once shows them only
 * while another page has a change waiting, so that change can still be saved from here.
 */
const SaveBar = ({ saving, onDiscard }: { saving: boolean; onDiscard: () => void }) => {
  const { isDirty } = useFormState();
  const ofForm = sectionOf(useParams().section)?.saves === 'form';

  if (!ofForm && !isDirty) return null;

  return <Form.SaveBar saving={saving} onDiscard={onDiscard} />;
};

/** Every form page at once, all but the open one hidden, so one Save sends what each changed. */
export const SettingsForm = ({
  settings,
  usage,
}: {
  settings: Settings;
  usage: Usage | undefined;
}) => {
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

  const navigate = useNavigate();

  // A value that is not valid may be on another page: Save opens the page it is on.
  const showInvalid = () =>
    requestAnimationFrame(() => {
      const page = document
        .querySelector('[data-settings-section] [aria-invalid="true"]')
        ?.closest('[data-settings-section]')
        ?.getAttribute('data-settings-section');

      if (page) void navigate(`/pms/settings/${page}`);

      // Said always: a value that is wrong may have no mark to scroll to.
      toast({
        variant: 'destructive',
        title: t('settings-invalid', 'Some values are not valid. Check them and save again.'),
      });
    });

  const submit = form.handleSubmit((values) => update.mutate(inputOf(values)), showInvalid);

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
        <SaveBar saving={update.isPending} onDiscard={() => restart()} />
      </form>
    </Form>
  );
};
