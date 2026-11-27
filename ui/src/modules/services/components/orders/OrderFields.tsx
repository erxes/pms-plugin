import { useTranslation } from 'react-i18next';
import { RowDateTime } from '~/components/DateRows.tsx';
import { RowInput, RowTextarea } from '~/components/Panel.tsx';
import { FIELD_ICONS } from '~/lib/fieldIcons.ts';
import { DurationInput } from '@/services/components/DurationInput.tsx';
import type { MenuLine } from '@/services/types/menu.ts';

/** How many, when and what staff should know. */
export const OrderFields = ({
  service,
  setQuantity,
}: {
  setQuantity: (value: number) => void;
  service?: Pick<MenuLine, 'id' | 'durationMinutes'>;
}) => {
  const { t } = useTranslation('pms');

  return (
    <>
      <RowInput
        label={t('Quantity')}
        icon={FIELD_ICONS.number}
        name="quantity"
        type="number"
        min={1}
        max={99}
        step={1}
        defaultValue={1}
        onChange={(event) => setQuantity(event.currentTarget.valueAsNumber)}
        required
      />
      <RowDateTime
        label={t('Requested start')}
        hint={t('service-local-time', 'In the property’s local time.')}
        icon={FIELD_ICONS.time}
        name="wantedAt"
      />
      <DurationInput key={service?.id} minutes={service?.durationMinutes} />
      <RowTextarea
        label={t('Note')}
        icon={FIELD_ICONS.note}
        name="note"
        rows={2}
        placeholder={t(
          'order-note-example',
          'Anything staff should know: allergies, a room to bring it to',
        )}
      />
    </>
  );
};
