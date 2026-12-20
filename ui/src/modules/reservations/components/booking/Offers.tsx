import { Accordion } from 'erxes-ui';
import { useTranslation } from 'react-i18next';
import { Blank } from '~/components/Blank.tsx';
import { FIELD_ICONS } from '~/lib/fieldIcons.ts';
import type { OffersProps } from '@/reservations/types/booking.ts';
import { RoomTypeOffers } from './RoomTypeOffers.tsx';

export const Offers = ({ availability, roomTypeId, choice, onOpen, onChoose }: OffersProps) => {
  const { t } = useTranslation('pms');
  const title = t('Room and rate');

  const { items, currency } = availability;
  const single = items.length === 1 && items[0]?.available ? items[0].roomType.id : undefined;
  const open = roomTypeId ?? single;

  return (
    <section className="@container flex min-w-0 flex-col gap-2">
      <h3 className="text-sm font-semibold">{title}</h3>
      {items.length ? (
        <div className="border-t">
          <Accordion
            value={open ? [open] : []}
            onValueChange={(opened) => {
              // Opening a room type chooses it; the chosen one stays open, so the header of the
              // open one does nothing.
              const next = opened.find((id) => id !== open);

              if (next) onOpen(next);
            }}
          >
            {items.map((item) => (
              <RoomTypeOffers
                key={item.roomType.id}
                item={item}
                currency={currency}
                selectedRate={
                  choice?.roomTypeId === item.roomType.id ? choice.ratePlanId : undefined
                }
                onChoose={onChoose}
              />
            ))}
          </Accordion>
        </div>
      ) : (
        <Blank
          icon={FIELD_ICONS.roomType}
          title={t('No room types to sell')}
          hint={t(
            'offers-no-room-types-hint',
            'Add a room type with rooms and a rate plan to sell it here.',
          )}
        />
      )}
    </section>
  );
};
