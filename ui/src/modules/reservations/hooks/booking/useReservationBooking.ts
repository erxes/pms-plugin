import { useMutation } from '@tanstack/react-query';
import type { TRecordDraftProps } from 'erxes-ui';
import { useState } from 'react';
import { useAfterSave } from '~/lib/mutate.ts';
import { orpc } from '~/orpc.ts';
import { calendarRoom } from '@/reservations/utils/bookingDefaults.ts';
import type { BookableStay, BookingStep } from '@/reservations/types/booking.ts';
import { useBookingOf } from './useBookingOf.ts';
import { useLostRoom } from '@/rooms/hooks/useLostRoom.ts';
import { useReservationDraft } from './useReservationDraft.ts';

export const useReservationBooking = (
  defaults: TRecordDraftProps['defaults'],
  onCreated: TRecordDraftProps['onCreated'],
  propertyId: string,
) => {
  const draft = useReservationDraft(defaults, propertyId);
  const bookingOf = useBookingOf();
  const [step, setStep] = useState<BookingStep>('stay');
  const [booking, setBooking] = useState<BookableStay | null>(null);
  const [unchosen, setUnchosen] = useState(false);

  const create = useMutation(
    orpc.reservation.create.mutationOptions({
      ...useAfterSave((saved: { id: string }) => onCreated(saved.id)),
      ...useLostRoom(),
    }),
  );

  const { choice, availability } = draft;
  const current = choice && !availability.isError ? { propertyId, choice } : null;
  const selected = step === 'guest' ? booking : current;

  const save = (form: FormData) => {
    setUnchosen(!selected);

    if (!selected) return;

    if (step === 'stay') {
      setBooking(selected);
      setStep('guest');

      return;
    }

    create.mutate({
      propertyId: selected.propertyId,
      ...selected.choice,
      ...draft.search,
      ...bookingOf(form, draft.guest),
    });
  };

  return {
    draft,
    step,
    booking,
    roomId: booking ? calendarRoom(defaults, booking, draft.search) : undefined,
    needsChoice: unchosen && !selected,
    pending: create.isPending,
    error: create.error,
    save,
    editStay: () => setStep('stay'),
  };
};
