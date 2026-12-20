import { Form, Input, Select } from 'erxes-ui';
import { useState } from 'react';
import { useFormContext, useWatch } from 'react-hook-form';
import { useTranslation } from 'react-i18next';
import { isNumberFormat, spellNumber } from '@pms/api/reservation-number';
import { hotelDay } from '~/lib/format.ts';
import { NumberRow } from './SettingsFields.tsx';
import type { SettingsValues } from '@/settings/types/settings.ts';

const TOKENS = '{prefix} {property} {year} {yy} {month} {day} {number}';

/** The usual formats, by how often the counter starts again from 1. */
const PRESETS = {
  '{prefix}-{year}{month}{day}-{number}': 'number-daily',
  '{prefix}-{year}{month}-{number}': 'number-monthly',
  '{prefix}-{year}-{number}': 'number-yearly',
  '{prefix}-{number}': 'number-running',
} as const;

const CUSTOM = 'custom';

const isPreset = (format: string): format is keyof typeof PRESETS => format in PRESETS;

/** How today's first reservation would be numbered in a format, or null if it can't be. */
export const useNumberExample = () => {
  const { control } = useFormContext<SettingsValues>();

  const [format, digits, prefix] = useWatch({
    control,
    name: ['reservationNumberFormat', 'reservationNumberDigits', 'reservationPrefix'],
  });

  return (template: string = format) =>
    isNumberFormat(template.trim()) && digits >= 1 && digits <= 8
      ? spellNumber(template.trim(), digits, {
          prefix: prefix.trim().toUpperCase(),
          property: 'HOTEL',
          day: hotelDay(undefined),
          counter: 1,
        })
      : null;
};

/** A choice of the usual formats, each shown as today's first number, or a format of one's own. */
const FormatSelect = ({
  custom,
  onCustom,
}: {
  custom: boolean;
  onCustom: (custom: boolean) => void;
}) => {
  const { t } = useTranslation('pms');
  const { control, setValue, watch } = useFormContext<SettingsValues>();
  const example = useNumberExample();
  const format = watch('reservationNumberFormat');
  const chosen = custom || !isPreset(format) ? CUSTOM : format;

  const nameOf = (value: string) =>
    isPreset(value) ? `${example(value) ?? value} · ${t(PRESETS[value])}` : t('Custom format');

  return (
    <Form.Item className="sm:col-span-2">
      <Form.Label>{t('Reservation number')}</Form.Label>
      <Select
        value={chosen}
        onValueChange={(value: string) => {
          onCustom(!isPreset(value));

          if (isPreset(value)) setValue('reservationNumberFormat', value, { shouldDirty: true });
        }}
      >
        <Select.Trigger aria-label={t('Reservation number')}>
          <Select.Value>{nameOf}</Select.Value>
        </Select.Trigger>
        <Select.Content>
          {[...Object.keys(PRESETS), CUSTOM].map((value) => (
            <Select.Item key={value} value={value}>
              {nameOf(value)}
            </Select.Item>
          ))}
        </Select.Content>
      </Select>
      {chosen === CUSTOM && (
        <Form.Field
          control={control}
          name="reservationNumberFormat"
          render={({ field }) => (
            <>
              <Form.Control>
                <Input
                  {...field}
                  aria-label={t('Custom format')}
                  maxLength={60}
                  spellCheck={false}
                />
              </Form.Control>
              <Form.Description>
                {t(
                  'reservation-number-hint',
                  'Use {{tokens}}. Prefix and property code share the same counter. Date tokens group the sequence by period.',
                  { tokens: TOKENS, interpolation: { escapeValue: false } },
                )}
              </Form.Description>
              {example() && (
                <Form.Description>
                  {t('reservation-number-example', 'For example: {{number}}', {
                    number: example(),
                  })}
                </Form.Description>
              )}
              <Form.Message />
            </>
          )}
        />
      )}
    </Form.Item>
  );
};

/** The reservation number's format and counter width. */
export const ReservationNumberRows = () => {
  const { t } = useTranslation('pms');
  const [custom, setCustom] = useState(false);

  return (
    <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
      <FormatSelect custom={custom} onCustom={setCustom} />
      <NumberRow name="reservationNumberDigits" label={t('Counter digits')} unit="#" />
    </div>
  );
};
