import { Form, Input } from 'erxes-ui';
import { useFormContext, useWatch } from 'react-hook-form';
import { useTranslation } from 'react-i18next';
import { isNumberFormat, spellNumber } from '@pms/api/reservation-number';
import { hotelDay } from '~/lib/format.ts';
import { NumberRow } from './SettingsFields.tsx';
import type { SettingsValues } from '@/settings/types/settings.ts';

const TOKENS = '{prefix} {property} {year} {yy} {month} {day} {number}';

/** The reservation number's format and counter width, with how today's first one would read. */
export const ReservationNumberRows = () => {
  const { t } = useTranslation('pms');
  const { control } = useFormContext<SettingsValues>();

  const [format, digits, prefix] = useWatch({
    control,
    name: ['reservationNumberFormat', 'reservationNumberDigits', 'reservationPrefix'],
  });

  const example =
    isNumberFormat(format.trim()) && digits >= 1 && digits <= 8
      ? spellNumber(format.trim(), digits, {
          prefix: prefix.trim().toUpperCase(),
          property: 'HOTEL',
          day: hotelDay(undefined),
          counter: 1,
        })
      : null;

  return (
    <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
      <Form.Field
        control={control}
        name="reservationNumberFormat"
        render={({ field }) => (
          <Form.Item className="sm:col-span-2">
            <Form.Label>{t('Reservation number')}</Form.Label>
            <Form.Control>
              <Input {...field} maxLength={60} spellCheck={false} />
            </Form.Control>
            <Form.Description>
              {t(
                'reservation-number-hint',
                'Use {{tokens}}. Prefix and property code share the same counter. Date tokens group the sequence by period.',
                {
                  tokens: TOKENS,
                  interpolation: { escapeValue: false },
                },
              )}
            </Form.Description>
            {example && (
              <Form.Description>
                {t('reservation-number-example', 'For example: {{number}}', { number: example })}
              </Form.Description>
            )}
            <Form.Message />
          </Form.Item>
        )}
      />
      <NumberRow name="reservationNumberDigits" label={t('Counter digits')} unit="#" />
    </div>
  );
};
