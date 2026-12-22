import { ORPCError } from '@orpc/client';
import { toast, useFormat } from 'erxes-ui';
import { type SyntheticEvent, useRef } from 'react';
import { useTranslation } from 'react-i18next';
import { z } from 'zod';
import { useLabel } from './format.ts';

/** Plan names stay as erxes sells them, in every language. */
const PLANS: Partial<Record<string, string>> = {
  free: 'Free',
  starter: 'Starter',
  plus: 'Plus',
  pro: 'Pro',
};

const planName = (tier?: string) => tier && (PLANS[tier] ?? tier);

/** A text the UI wrote itself, shown as a failure. */
const Said = z.object({ message: z.string() });

/** What a refusal's `data` may hold that its text names (the API's `ERRORS`). */
const Facts = z
  .object({
    record: z.string(),
    tier: z.string(),
    current: z.string(),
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
    name: z.string(),
    outlet: z.string(),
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
    closedThrough: z.string().nullable(),
    reservations: z.number(),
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
      tier: planName(facts.tier),
      current: planName(facts.current),
      status: facts.status && label(facts.status),
      state: facts.state && label(facts.state),
      method: facts.method && label(facts.method),
      date: day(facts.date),
      today: day(facts.today),
      checkIn: day(facts.checkIn),
      checkOut: day(facts.checkOut),
      nights: facts.nights?.map(day).join(', '),
      closedThrough: day(facts.closedThrough ?? undefined),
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

let lastToast = { text: '', at: 0 };

/**
 * A failure as a toast. The same text in the same moment is one failure reported twice (a
 * mutation's `onError` and the form that prints it), so it shows once; a second press says it again.
 */
export const toastError = (text: string) => {
  const now = Date.now();

  if (text === lastToast.text && now - lastToast.at < 250) return;

  lastToast = { text, at: now };
  toast({ variant: 'destructive', title: text });
};

/**
 * Scrolls a field to the middle of its panel and focuses it, or the control it stands for. A field
 * on a page or in a section that is still opening has no box yet, so it waits a few frames for one.
 */
export const showField = (field: HTMLElement, frames = 30) => {
  if (field.getClientRects().length === 0 && frames > 0) {
    requestAnimationFrame(() => showField(field, frames - 1));

    return;
  }

  field.scrollIntoView({ block: 'center', behavior: 'smooth' });
  field.focus({ preventScroll: true });
};

/** A field's label, read from its `<label>`, `aria-label` or the control beside it. */
const labelOf = (field: HTMLElement) => {
  const control = field.parentElement?.querySelector('[aria-labelledby]');
  const labelId = control?.getAttribute('aria-labelledby');

  const text =
    field.getAttribute('aria-label') ??
    (field instanceof HTMLInputElement ? field.labels?.[0]?.textContent : null) ??
    (labelId ? document.getElementById(labelId)?.textContent : null);

  // A required row's label ends in its asterisk.
  return text?.replace(/\s*\*\s*$/, '').trim();
};

const isField = (target: EventTarget) =>
  target instanceof HTMLInputElement ||
  target instanceof HTMLSelectElement ||
  target instanceof HTMLTextAreaElement;

/**
 * `onInvalidCapture` for a native form: the first field the browser refuses is scrolled into
 * view and named in a toast. The browser marks only a field it can show, and a picked day, a
 * select or a closed section keeps its value out of sight, so Save would otherwise do nothing.
 */
export const useInvalidField = () => {
  const { t } = useTranslation('pms');
  const said = useRef(false);

  return (event: SyntheticEvent<HTMLFormElement>) => {
    const field = event.target;

    // Every refused field fires its own event; the first one is the one to show.
    if (said.current || !isField(field)) return;

    said.current = true;
    // A frame later: a closed section opens on the same event, and then the field can show.
    requestAnimationFrame(() => {
      said.current = false;
      showField(field);

      const label = labelOf(field);

      toastError(
        label
          ? t('field-invalid', '{{label}}: {{problem}}', {
              label,
              problem: field.validationMessage,
            })
          : field.validationMessage,
      );
    });
  };
};
