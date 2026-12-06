import { ORPCError } from '@orpc/client';
import { useFormat } from 'erxes-ui';
import { useTranslation } from 'react-i18next';
import { z } from 'zod';
import { useLabel } from './format.ts';

/** A text the UI wrote itself, shown as a failure. */
const Said = z.object({ message: z.string() });

/** What a refusal's `data` may hold that its text names (the API's `ERRORS`). */
const Facts = z
  .object({
    record: z.string(),
    status: z.string(),
    state: z.string(),
    method: z.string(),
    field: z.string(),
    max: z.number(),
    count: z.number(),
    minStay: z.number(),
    maxStay: z.number(),
    maxAdults: z.number(),
    maxChildren: z.number(),
    maxOccupancy: z.number(),
    number: z.string(),
    room: z.string(),
    check: z.string(),
    table: z.string(),
    tables: z.string(),
    opensAt: z.string().nullable(),
    closesAt: z.string().nullable(),
    value: z.string(),
    reason: z.string(),
    currency: z.string(),
    date: z.string(),
    today: z.string(),
    checkIn: z.string(),
    checkOut: z.string(),
    nights: z.array(z.string()),
    shortages: z.array(
      z.object({
        roomTypeName: z.string(),
        night: z.string(),
        needed: z.number(),
        available: z.number(),
      }),
    ),
  })
  .partial();

/** A refusal as the API sends it, or as an OTA booking kept it: its code, English text and facts. */
export type Refusal = { code: string; message: string; data?: unknown };

/**
 * A refusal in the member's language: its code shown as `error-<CODE>` (with the `field` as
 * i18next context when there is one), its English `message` only where no text says it.
 */
export const useRefusalText = () => {
  const { t } = useTranslation('pms');
  const label = useLabel();
  const format = useFormat();
  const day = (value?: string) => value && format.date(`${value}T00:00:00`);

  return ({ code, message, data }: Refusal): string => {
    const facts = Facts.safeParse(data).data ?? {};

    return t(`error-${code}`, {
      defaultValue: message,
      context: facts.field,
      ...facts,
      record: facts.record && label(facts.record),
      status: facts.status && label(facts.status),
      state: facts.state && label(facts.state),
      method: facts.method && label(facts.method),
      date: day(facts.date),
      today: day(facts.today),
      checkIn: day(facts.checkIn),
      checkOut: day(facts.checkOut),
      nights: facts.nights?.map(day).join(', '),
      shortages: facts.shortages
        ?.map((shortage) =>
          t('group-shortage', '{{roomType}} on {{night}}: {{available}} free, {{needed}} needed', {
            ...shortage,
            roomType: shortage.roomTypeName,
            night: day(shortage.night),
          }),
        )
        .join('; '),
    });
  };
};

/**
 * A failure in the member's language: the API's refusals as `useRefusalText` says them, and a
 * text the UI wrote itself (`{ message }`) as is.
 */
export const useErrorText = () => {
  const { t } = useTranslation('pms');
  const refusal = useRefusalText();

  return (error: unknown): string => {
    if (error instanceof ORPCError) {
      if (!error.defined) {
        // Core not answering, as the API passes it on (passCoreError).
        if (error.status === 503) {
          return t('error-SERVICE_UNAVAILABLE', 'erxes could not be reached. Try again shortly.');
        }

        return error.status === 400
          ? t('error-input', 'Check what you entered and try again')
          : t('error-unexpected', 'Something went wrong. Try again in a moment.');
      }

      return refusal(error);
    }

    const said = Said.safeParse(error);

    if (said.success && !(error instanceof Error)) return said.data.message;

    return t('error-offline', 'Property management didn’t answer. Try again in a moment.');
  };
};

/** `useErrorText` as a component, for where a failure is shown in place of content. */
export const ErrorMessage = ({ error }: { error: unknown }) => useErrorText()(error);
