import { useQuery } from '@tanstack/react-query';
import { fromAmountInput, PanelSection } from 'erxes-ui';
import { useTranslation } from 'react-i18next';
import { RowInput } from '~/components/Panel.tsx';
import { useAccess } from '~/lib/access.tsx';
import { FIELD_ICONS } from '~/lib/fieldIcons.ts';
import { text } from '~/lib/form.ts';
import { usePropertyAtOpen } from '~/lib/property.tsx';
import { orpc } from '~/orpc.ts';
import { RoomNumbersField } from '@/rooms/components/RoomNumbersField.tsx';
import { roomNumbers } from '@/rooms/utils/roomNumbers.ts';

/** What a new room type may start with: its rooms and its nightly price, each if allowed. */
export const useRoomTypeStart = (propertyId?: string) => {
  const { can } = useAccess();
  const { property } = usePropertyAtOpen();
  const id = propertyId ?? property?.id ?? '';
  const chosen = useQuery(orpc.property.get.queryOptions({ input: { id }, enabled: !!id }));
  const currency = chosen.data?.currency;

  return {
    rooms: can('pms.room.manage'),
    price: can('pms.rate.manage') ? currency : undefined,
    /** The form's rooms and price, or null when the typed room numbers do not parse. */
    read: (form: FormData) => {
      const typed = form.has('numbers') ? roomNumbers(text(form, 'numbers')) : { numbers: [] };
      const amount = form.has('price') ? text(form, 'price') : '';

      if (!typed.numbers) return null;

      return {
        rooms: typed.numbers.length ? typed.numbers : undefined,
        price: amount && currency ? fromAmountInput(amount, currency) : undefined,
      };
    },
  };
};

export const RoomTypeStart = ({
  start,
  disabled,
}: {
  start: ReturnType<typeof useRoomTypeStart>;
  disabled?: boolean;
}) => {
  const { t } = useTranslation('pms');

  if (!start.rooms && !start.price) return null;

  return (
    <PanelSection title={t('Rooms and price', 'Rooms and price')} nested>
      {start.rooms && <RoomNumbersField disabled={disabled} />}
      {start.price && (
        <RowInput
          label={t('Per night')}
          icon={FIELD_ICONS.amount}
          name="price"
          type="number"
          min={0}
          step="any"
          unit={start.price}
          hint={t(
            'room-type-price-hint',
            'Goes in your main rate plan, all year. Add seasons there later.',
          )}
        />
      )}
    </PanelSection>
  );
};
