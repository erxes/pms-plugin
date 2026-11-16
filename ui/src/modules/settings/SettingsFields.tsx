import { IconBuilding } from '@tabler/icons-react';
import { Form, Input, InputGroup, Select, Switch } from 'erxes-ui';
import type { ReactNode } from 'react';
import { useFormContext } from 'react-hook-form';
import { useTranslation } from 'react-i18next';
import { TimeSelect } from '~/components/DateRows.tsx';
import { label as labelOf } from '~/lib/format.ts';
import type { SettingsValues } from './settingsValues.ts';

const OwnValues = ({ places }: { places: string[] | undefined }) => {
  const { t } = useTranslation('pms');

  if (!places?.length) return null;

  const shown = places.slice(0, 3).join(', ');
  const more = places.length - 3;

  return (
    <p className="flex items-start gap-1.5 text-xs text-muted-foreground">
      <IconBuilding className="mt-px size-3.5 shrink-0" />
      <span>
        {more > 0
          ? t('own-values-more', '{{shown}} and {{count}} more set their own.', {
              shown,
              count: more,
            })
          : t('own-values', '{{shown}} set their own.', { shown, count: places.length })}
      </span>
    </p>
  );
};

const Hint = ({ hint, own }: { hint?: string; own?: string[] }) => (
  <>
    {hint && <Form.Description>{hint}</Form.Description>}
    <OwnValues places={own} />
  </>
);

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
          <Form.Label required>{label}</Form.Label>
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
  own,
}: {
  name: 'checkInTime' | 'checkOutTime';
  label: string;
  hint: string;
  own?: string[];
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
            <TimeSelect value={field.value} onChange={field.onChange} />
          </Form.Control>
          <Hint hint={hint} own={own} />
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
  own,
  step,
}: {
  name: 'holdMinutes' | 'taxPercent';
  label: string;
  unit: string;
  hint?: string;
  own?: string[];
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
          <Hint hint={hint} own={own} />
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
  own,
}: {
  name: 'taxIncluded' | 'requireInspection' | 'settleAtCheckOut';
  label: string;
  hint: ReactNode;
  own?: string[];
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
              <OwnValues places={own} />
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
