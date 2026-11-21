import { useTranslation } from 'react-i18next';
import type { BookingStep } from '@/reservations/types/booking.ts';

export const StepHeading = ({ step }: { step: BookingStep }) => {
  const { t } = useTranslation('pms');

  return (
    <div className="mb-2 flex items-baseline justify-between gap-2 border-b pb-2">
      <h3 className="text-sm font-semibold">
        {step === 'stay' ? t('Stay and rate') : t('Guest and room')}
      </h3>
      <span className="text-xs text-muted-foreground">
        {t('reservation-step', '{{step}} of 2', { step: step === 'stay' ? 1 : 2 })}
      </span>
    </div>
  );
};
