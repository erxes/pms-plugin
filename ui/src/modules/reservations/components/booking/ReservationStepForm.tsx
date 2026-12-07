import { Button, Spinner, useFocusFirstField } from 'erxes-ui';
import { type ReactNode, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { BookingStep } from '@/reservations/types/booking.ts';
import { ErrorText } from '~/components/Page.tsx';
import { useInvalidField } from '~/lib/errors.ts';
import { useUnsavedForm } from '~/lib/unsaved.ts';

export const ReservationStepForm = ({
  step,
  save,
  onCancel,
  pending,
  error,
  children,
}: {
  step: BookingStep;
  save: (form: FormData) => void;
  onCancel: () => void;
  pending: boolean;
  error: unknown;
  children: ReactNode;
}) => {
  const { t } = useTranslation('pms');
  const body = useRef<HTMLDivElement>(null);
  useFocusFirstField(body);

  // Both steps are one form, so a property switch asks while any of it is filled in.
  const unsaved = useUnsavedForm();
  const first = step === 'stay';
  const [tries, setTries] = useState(0);
  const showInvalid = useInvalidField();

  return (
    <form
      {...unsaved.props}
      className="flex min-h-0 flex-1 flex-col"
      aria-busy={pending || undefined}
      onInvalidCapture={showInvalid}
      onSubmit={(event) => {
        event.preventDefault();
        setTries(tries + 1);
        save(new FormData(event.currentTarget));
      }}
    >
      <div ref={body} className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto p-4">
        {children}
        <ErrorText error={error} tries={tries} />
      </div>
      <div className="flex shrink-0 justify-end gap-2 border-t bg-background px-4 py-3">
        <Button type="button" variant="ghost" size="sm" disabled={pending} onClick={onCancel}>
          {t(first ? 'Cancel' : 'Back')}
        </Button>
        <Button type="submit" size="sm" disabled={pending}>
          {pending && <Spinner size="sm" />}
          {first ? t('Continue') : t('Create reservation')}
        </Button>
      </div>
    </form>
  );
};
