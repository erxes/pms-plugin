import { Form, Input, Select, Switch } from 'erxes-ui';
import { TimeSelect } from '~/components/DateRows.tsx';
import { useFormContext } from 'react-hook-form';
import { useTranslation } from 'react-i18next';
import { label as labelOf } from '~/lib/format.ts';
import type { SettingsValues } from './settingsValues.ts';

type TextName =
  | 'reservationPrefix'
  | 'folioPrefix'
  | 'maintenancePrefix'
  | 'checkInTime'
  | 'checkOutTime';

export const TextRow = ({
  name,
  label,
  type = 'text',
  maxLength,
}: {
  name: TextName;
  label: string;
  type?: 'text' | 'time';
  maxLength?: number;
}) => {
  const { control } = useFormContext<SettingsValues>();

  return (
    <Form.Field
      control={control}
      name={name}
      render={({ field }) => (
        <Form.Item>
          <Form.Label required>{label}</Form.Label>
          <Form.Control>
            {type === 'time' ? (
              <TimeSelect value={field.value} onChange={field.onChange} />
            ) : (
              <Input {...field} maxLength={maxLength} />
            )}
          </Form.Control>
          <Form.Message />
        </Form.Item>
      )}
    />
  );
};

export const NumberRow = ({
  name,
  label,
  hint,
  step,
}: {
  name: 'holdMinutes' | 'taxPercent';
  label: string;
  hint?: string;
  step?: string;
}) => {
  const { control } = useFormContext<SettingsValues>();

  return (
    <Form.Field
      control={control}
      name={name}
      render={({ field }) => (
        <Form.Item>
          <Form.Label required>{label}</Form.Label>
          <Form.Control>
            <Input
              {...field}
              type="number"
              step={step}
              value={Number.isNaN(field.value) ? '' : field.value}
              onChange={(event) => field.onChange(event.target.valueAsNumber)}
            />
          </Form.Control>
          {hint && <Form.Description>{hint}</Form.Description>}
          <Form.Message />
        </Form.Item>
      )}
    />
  );
};

export const SwitchRow = ({
  name,
  label,
  hint,
}: {
  name: 'taxIncluded' | 'requireInspection' | 'settleAtCheckOut';
  label: string;
  hint: string;
}) => {
  const { control } = useFormContext<SettingsValues>();

  return (
    <Form.Field
      control={control}
      name={name}
      render={({ field }) => (
        <Form.Item>
          <div className="flex items-center justify-between gap-4">
            <div className="flex min-w-0 flex-col gap-0.5">
              <Form.Label>{label}</Form.Label>
              <Form.Description>{hint}</Form.Description>
            </div>
            <Form.Control>
              <Switch
                checked={field.value}
                disabled={field.disabled}
                onCheckedChange={field.onChange}
              />
            </Form.Control>
          </div>
        </Form.Item>
      )}
    />
  );
};

export const SelectRow = ({
  name,
  label,
  hint,
  options,
  names,
}: {
  name: 'noShowCharge' | 'occupancyBase';
  label: string;
  hint: string;
  options: readonly string[];
  names?: Record<string, string>;
}) => {
  const { t } = useTranslation('pms');
  const { control } = useFormContext<SettingsValues>();
  const nameOf = (option: string) => names?.[option] ?? t(labelOf(option));

  return (
    <Form.Field
      control={control}
      name={name}
      render={({ field }) => (
        <Form.Item>
          <Form.Label>{label}</Form.Label>
          <Select value={field.value} disabled={field.disabled} onValueChange={field.onChange}>
            <Form.Control>
              <Select.Trigger>
                <Select.Value>{(value: string) => (value ? nameOf(value) : '')}</Select.Value>
              </Select.Trigger>
            </Form.Control>
            <Select.Content>
              {options.map((option) => (
                <Select.Item key={option} value={option}>
                  {nameOf(option)}
                </Select.Item>
              ))}
            </Select.Content>
          </Select>
          <Form.Description>{hint}</Form.Description>
          <Form.Message />
        </Form.Item>
      )}
    />
  );
};
