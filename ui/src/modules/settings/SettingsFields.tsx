import { Form, Input, InputGroup, Select, Switch } from 'erxes-ui';
import type { ReactNode } from 'react';
import { useFormContext } from 'react-hook-form';
import { useTranslation } from 'react-i18next';
import { TimeSelect } from '~/components/DateRows.tsx';
import { label as labelOf } from '~/lib/format.ts';
import type { SettingsValues } from './settingsValues.ts';

export const PrefixRow = ({
  name,
  label,
  next,
}: {
  name: 'reservationPrefix' | 'folioPrefix' | 'maintenancePrefix';
  label: string;
  next: number | undefined;
}) => {
  const { t } = useTranslation('pms');
  const { control, watch } = useFormContext<SettingsValues>();
  const prefix = watch(name).trim().toUpperCase();

  return (
    <Form.Field
      control={control}
      name={name}
      render={({ field }) => (
        <Form.Item>
          <Form.Label>{label}</Form.Label>
          <Form.Control>
            <Input
              {...field}
              maxLength={10}
              onChange={(event) => field.onChange(event.target.value.toUpperCase())}
            />
          </Form.Control>
          {next !== undefined && prefix && (
            <Form.Description>
              {t('next-number', 'Next: {{number}}', {
                number: `${prefix}-${String(next).padStart(6, '0')}`,
              })}
            </Form.Description>
          )}
          <Form.Message />
        </Form.Item>
      )}
    />
  );
};

export const TimeRow = ({
  name,
  label,
  hint,
}: {
  name: 'checkInTime' | 'checkOutTime';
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
          <Form.Label>{label}</Form.Label>
          <Form.Control>
            <TimeSelect value={field.value} onChange={field.onChange} />
          </Form.Control>
          {hint && <Form.Description>{hint}</Form.Description>}
          <Form.Message />
        </Form.Item>
      )}
    />
  );
};

export const NumberRow = ({
  name,
  label,
  unit,
  hint,
  step,
}: {
  name: 'holdMinutes' | 'taxPercent';
  label: string;
  unit: string;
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
          <Form.Label>{label}</Form.Label>
          <InputGroup>
            <Form.Control>
              <InputGroup.Input
                {...field}
                type="number"
                inputMode="decimal"
                min={0}
                step={step}
                value={Number.isNaN(field.value) ? '' : field.value}
                onChange={(event) => field.onChange(event.target.valueAsNumber)}
              />
            </Form.Control>
            <InputGroup.Addon align="end">{unit}</InputGroup.Addon>
          </InputGroup>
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
  hint: ReactNode;
}) => {
  const { control } = useFormContext<SettingsValues>();

  return (
    <Form.Field
      control={control}
      name={name}
      render={({ field }) => (
        <Form.Item>
          <div className="flex items-center justify-between gap-4">
            <div className="flex min-w-0 flex-col gap-1">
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
  options,
}: {
  name: 'noShowCharge' | 'occupancyBase';
  label: string;
  options: Record<string, { name: string; hint: string }>;
}) => {
  const { t } = useTranslation('pms');
  const { control, watch } = useFormContext<SettingsValues>();
  const chosen = options[watch(name)];
  const nameOf = (option: string) => options[option]?.name ?? t(labelOf(option));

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
              {Object.keys(options).map((option) => (
                <Select.Item key={option} value={option}>
                  {nameOf(option)}
                </Select.Item>
              ))}
            </Select.Content>
          </Select>
          {chosen && <Form.Description>{chosen.hint}</Form.Description>}
          <Form.Message />
        </Form.Item>
      )}
    />
  );
};
