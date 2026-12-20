import { Checkbox, Form, Switch } from 'erxes-ui';
import { useId } from 'react';
import { useFormContext } from 'react-hook-form';
import { useTranslation } from 'react-i18next';
import type { GuestRule, SettingsValues } from '@/settings/types/settings.ts';
import { META, CHANNELS } from '@/settings/constants/guestMessages.ts';

/** Email, SMS or both: at least one stays ticked. */
const Channels = ({ rule, onChange }: { rule: GuestRule; onChange: (next: GuestRule) => void }) => {
  const { t } = useTranslation('pms');

  return (
    <div className="flex gap-4 sm:w-60">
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
  );
};

const Row = ({ rule, onChange }: { rule: GuestRule; onChange: (next: GuestRule) => void }) => {
  const { t } = useTranslation('pms');
  const meta = META[rule.message];
  const id = useId();

  return (
    <li className="flex items-start gap-4 py-3 sm:items-center">
      <div className="flex min-w-0 flex-1 flex-col gap-2 sm:flex-row sm:items-center sm:gap-4">
        <div className="flex min-w-0 flex-1 flex-col">
          <label htmlFor={id} className="text-sm font-medium">
            {t(meta.label)}
          </label>
          <span className="text-xs text-muted-foreground">{t(meta.hint)}</span>
        </div>
        <Channels rule={rule} onChange={onChange} />
      </div>
      <Switch id={id} checked={rule.on} onCheckedChange={(on) => onChange({ ...rule, on })} />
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
