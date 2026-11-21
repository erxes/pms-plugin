import { Checkbox, Form, Switch } from 'erxes-ui';
import { useId } from 'react';
import { useFormContext } from 'react-hook-form';
import { useTranslation } from 'react-i18next';
import type { GuestKey, GuestRule, SettingsValues } from '@/settings/form/settingsValues.ts';

const META: Record<GuestKey, { label: string; hint: string }> = {
  'pms.guest.confirmed': { label: 'Booking confirmed', hint: 'The dates, room and total.' },
  'pms.guest.changed': {
    label: 'Booking changed',
    hint: 'New dates, room type, guests or price on a confirmed booking.',
  },
  'pms.guest.cancelled': { label: 'Booking cancelled', hint: 'With the refund due, if any.' },
  'pms.guest.paid': { label: 'Payment receipt', hint: 'Each payment the hotel receives.' },
  'pms.guest.arriving': {
    label: 'Arriving tomorrow',
    hint: 'At 10:00 hotel time the day before, with the check-in time.',
  },
};

const CHANNELS = [
  { channel: 'email', label: 'Email' },
  { channel: 'sms', label: 'SMS' },
] as const satisfies { channel: GuestRule['channels'][number]; label: string }[];

const Row = ({ rule, onChange }: { rule: GuestRule; onChange: (next: GuestRule) => void }) => {
  const { t } = useTranslation('pms');
  const meta = META[rule.message];
  const id = useId();

  return (
    <li className="flex flex-col gap-2 py-3 sm:flex-row sm:items-center sm:gap-4">
      <div className="flex min-w-0 flex-1 items-start gap-3">
        <Switch
          id={id}
          checked={rule.on}
          onCheckedChange={(on) => onChange({ ...rule, on })}
          className="mt-0.5"
        />
        <div className="flex min-w-0 flex-col">
          <label htmlFor={id} className="text-sm font-medium">
            {t(meta.label)}
          </label>
          <span className="text-xs text-muted-foreground">{t(meta.hint)}</span>
        </div>
      </div>
      <div className="flex gap-4 pl-12 sm:w-60 sm:pl-0">
        {CHANNELS.map(({ channel, label }) => (
          <label key={channel} className="flex items-center gap-2 text-sm">
            <Checkbox
              disabled={!rule.on || (rule.channels.length === 1 && rule.channels.includes(channel))}
              checked={rule.channels.includes(channel)}
              onCheckedChange={(checked) =>
                onChange({
                  ...rule,
                  channels: CHANNELS.map((option) => option.channel).filter((option) =>
                    option === channel ? checked : rule.channels.includes(option),
                  ),
                })
              }
            />
            {t(label)}
          </label>
        ))}
      </div>
    </li>
  );
};

export const GuestMessages = () => {
  const { t } = useTranslation('pms');
  const { control } = useFormContext<SettingsValues>();

  return (
    <Form.Field
      control={control}
      name="guestMessages"
      render={({ field }) => (
        <div className="flex flex-col">
          <p className="text-xs font-medium uppercase text-muted-foreground">
            {t('Messages to guests')}
          </p>
          <p className="text-xs text-muted-foreground">
            {t(
              'guest-messages-hint',
              'Sent to the guest who booked, to their email or phone in erxes. Guests who sign in on your website also see them there.',
            )}
          </p>
          <ul className="divide-y">
            {field.value.map((rule) => (
              <Row
                key={rule.message}
                rule={rule}
                onChange={(next) =>
                  field.onChange(
                    field.value.map((row) => (row.message === next.message ? next : row)),
                  )
                }
              />
            ))}
          </ul>
        </div>
      )}
    />
  );
};
