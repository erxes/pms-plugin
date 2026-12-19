import { Form } from 'erxes-ui';
import type { Settings } from '~/lib/api.ts';
import { Notifications } from '@/settings/components/notifications/NotificationsSection.tsx';
import { useSettingsForm } from '@/settings/hooks/form/useSettingsForm.ts';
import type { Usage } from '@/settings/types/settings.ts';
import { Guests, Payments } from './SettingsLists.tsx';
import { Approvals, CashShifts, Tax } from './MoneySections.tsx';
import { Arrivals, Cancellations, Housekeeping, Numbering, Reports } from './SettingsSections.tsx';
import { SettingsLeaveGuard } from './SettingsLeaveGuard.tsx';
import { SettingsSaveBar } from './SettingsSaveBar.tsx';

/** Every form page at once, all but the open one hidden, so one Save sends what each changed. */
export const SettingsForm = ({
  settings,
  usage,
}: {
  settings: Settings;
  usage: Usage | undefined;
}) => {
  const { form, version, submit, restart, saving } = useSettingsForm(settings);

  return (
    <Form {...form}>
      <form
        className="flex min-w-0 flex-col gap-4"
        noValidate
        onSubmit={(event) => void submit(event)}
      >
        <SettingsLeaveGuard />
        <Numbering usage={usage} />
        <Arrivals />
        <Guests />
        <Tax />
        <Payments currency={settings.propertyCurrency} taken={settings.cashCurrencies} />
        <Approvals currency={settings.propertyCurrency} />
        <CashShifts />
        <Cancellations version={version} />
        <Housekeeping />
        <Reports />
        <Notifications />
        <SettingsSaveBar saving={saving} onDiscard={() => restart()} />
      </form>
    </Form>
  );
};
