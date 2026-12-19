import { Form, Input, InputGroup, Select, Switch } from 'erxes-ui';
import type { ReactNode } from 'react';
import { useId } from 'react';
import { useFormContext } from 'react-hook-form';
import { useTranslation } from 'react-i18next';
import { TimeSelect } from '~/components/DateRows.tsx';
import { useLabel } from '~/lib/format.ts';
import type { SettingsValues } from '@/settings/types/settings.ts';
import type { Choice } from '@/settings/types/formFields.ts';

export const PrefixRow = ({
  name,
  label,
  next,
  example,
}: {
  name: 'reservationPrefix' | 'folioPrefix' | 'maintenancePrefix' | 'checkPrefix';
  label: string;
  next?: number;
  /** How a whole number reads, for a prefix whose number is more than prefix and counter. */
  example?: string | null;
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
          {example && (
            <Form.Description>
              {t('reservation-number-example', 'For example: {{number}}', { number: example })}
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
  name: 'checkInTime' | 'checkOutTime' | 'dayClosesAt';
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
  name: 'holdMinutes' | 'taxPercent' | 'reservationNumberDigits' | 'approvalLimit';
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
  disabled = false,
}: {
  name:
    | 'taxIncluded'
    | 'requireInspection'
    | 'settleAtCheckOut'
    | 'autoNoShow'
    | 'cashShifts'
    | 'approvals';
  label: string;
  hint: ReactNode;
  /** Off while it means nothing, such as tax in the price at a rate of 0. */
  disabled?: boolean;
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
                disabled={disabled || field.disabled}
                onCheckedChange={field.onChange}
              />
            </Form.Control>
          </div>
        </Form.Item>
      )}
    />
  );
};

export const ToggleList = ({
  name,
  label,
  options,
  keepOne,
}: {
  name: 'paymentMethods' | 'requiredGuestDetails' | 'cashCurrencies';
  label: string;
  options: Record<string, Choice>;
  keepOne?: string;
}) => {
  const { control } = useFormContext<SettingsValues>();
  const entries = Object.entries(options);
  const id = useId();

  return (
    <Form.Field
      control={control}
      name={name}
      render={({ field }) => {
        const chosen = new Set<string>(field.value);

        const toggle = (option: string, on: boolean) =>
          field.onChange(
            on ? [...field.value, option] : field.value.filter((key) => key !== option),
          );

        return (
          <Form.Item>
            <Form.Label>{label}</Form.Label>
            <ul className="flex flex-col divide-y rounded-md border">
              {entries.map(([option, { name: title, hint, icon: Icon }]) => {
                const on = chosen.has(option);
                const last = Boolean(keepOne) && on && chosen.size === 1;
                const switchId = `${id}-${option}`;

                return (
                  <li key={option} className="flex items-center gap-3 px-3 py-2.5">
                    <label
                      htmlFor={switchId}
                      className="flex min-w-0 flex-1 cursor-pointer items-center gap-3"
                    >
                      <Icon className="size-4 shrink-0 text-muted-foreground" />
                      <span className="flex min-w-0 flex-col gap-0.5">
                        <span className="text-sm font-medium">{title}</span>
                        <span className="text-xs text-muted-foreground">
                          {last ? `${hint} ${keepOne}` : hint}
                        </span>
                      </span>
                    </label>
                    <Switch
                      id={switchId}
                      checked={on}
                      disabled={Boolean(field.disabled) || last}
                      onCheckedChange={(next: boolean) => toggle(option, next)}
                    />
                  </li>
                );
              })}
            </ul>
            <Form.Message />
          </Form.Item>
        );
      }}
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
  const valueName = useLabel();
  const { control, watch } = useFormContext<SettingsValues>();
  const chosen = options[watch(name)];
  const nameOf = (option: string) => options[option]?.name ?? valueName(option);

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
