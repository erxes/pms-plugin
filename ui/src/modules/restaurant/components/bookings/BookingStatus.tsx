import {
  type Icon,
  IconArmchair,
  IconCheck,
  IconCircleCheck,
  IconUserOff,
  IconX,
} from '@tabler/icons-react';
import { Button } from 'erxes-ui';
import { useTranslation } from 'react-i18next';
import { useAccess } from '~/lib/access.tsx';
import { useSetBookingStatus } from '@/restaurant/hooks/useBookings.ts';
import type { TableBooking, TableBookingStatus } from '@/restaurant/types.ts';

/** How a booking reads on the timeline: its colours follow its status, as the badges' do. */
export const BLOCK_TONES = {
  requested: 'border-warning bg-warning/20 text-warning-text',
  booked: 'border-info bg-info/20 text-info-text',
  seated: 'border-success bg-success/20 text-success-text',
  completed: 'border-border bg-muted/60 text-muted-foreground',
  cancelled: 'border-border bg-muted/40 text-muted-foreground line-through',
  no_show: 'border-destructive bg-destructive/15 text-destructive-text',
} as const satisfies Record<TableBookingStatus, string>;

type Step = 'booked' | 'seated' | 'completed' | 'cancelled' | 'no_show';

/** The steps each status allows, the usual one first. */
const NEXT: Record<TableBookingStatus, Step[]> = {
  requested: ['booked', 'seated', 'cancelled'],
  booked: ['seated', 'no_show', 'cancelled'],
  seated: ['completed'],
  completed: [],
  cancelled: [],
  no_show: [],
};

const useSteps = () => {
  const { t } = useTranslation('pms');

  return {
    booked: { label: t('confirm-booking', 'Confirm'), icon: IconCheck },
    seated: { label: t('seat-guests', 'Seat guests'), icon: IconArmchair },
    completed: { label: t('complete-booking', 'Complete'), icon: IconCircleCheck },
    no_show: { label: t('No-show'), icon: IconUserOff },
    cancelled: { label: t('cancel-booking', 'Cancel booking'), icon: IconX },
  } satisfies Record<Step, { label: string; icon: Icon }>;
};

/**
 * The booking's next steps as buttons: the usual one filled, the others outlined. Seating the
 * guests opens their check at the first table.
 */
export const StatusButtons = ({
  booking,
  onSeated,
}: {
  booking: TableBooking;
  onSeated?: (checkId: string) => void;
}) => {
  const steps = useSteps();
  const setStatus = useSetBookingStatus();
  const { can } = useAccess();

  if (!can('pms.table_booking.manage')) return null;

  return (
    <div className="flex flex-wrap gap-2">
      {NEXT[booking.status].map((step, index) => {
        const { label, icon: StepIcon } = steps[step];

        return (
          <Button
            key={step}
            variant={index === 0 ? 'default' : 'outline'}
            disabled={setStatus.isPending}
            onClick={() =>
              setStatus.mutate(
                { id: booking.id, status: step },
                {
                  onSuccess: (moved) => {
                    if (moved.checkId && step === 'seated') onSeated?.(moved.checkId);
                  },
                },
              )
            }
          >
            <StepIcon />
            {label}
          </Button>
        );
      })}
    </div>
  );
};
