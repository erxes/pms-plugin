import { PanelSection } from 'erxes-ui';
import { useTranslation } from 'react-i18next';
import { RowInput, RowSelect, RowTextarea } from '~/components/Panel.tsx';
import { RowsNameCode } from '~/components/NameCode.tsx';
import { FIELD_ICONS } from '~/lib/fieldIcons.ts';
import { PropertyInput } from '@/rooms/Pickers.tsx';
import type { RoomType } from '@/properties/types/roomType.ts';
import { ROOM_TYPE_STATUSES } from '@/properties/constants/roomTypes.ts';

export const Occupancy = ({ roomType }: { roomType?: RoomType }) => {
  const { t } = useTranslation('pms');
  const people = { icon: FIELD_ICONS.occupancy, type: 'number', max: 50, required: true };

  return (
    <PanelSection title={t('Occupancy')} nested>
      <RowInput
        {...people}
        label={t('Base guests')}
        hint={t('base-guests-hint', 'Guests the room price covers')}
        name="baseOccupancy"
        min={1}
        defaultValue={roomType?.baseOccupancy ?? 2}
      />
      <RowInput
        {...people}
        label={t('Max guests')}
        name="maxOccupancy"
        min={1}
        defaultValue={roomType?.maxOccupancy ?? 2}
      />
      <RowInput
        {...people}
        label={t('Max adults')}
        name="maxAdults"
        min={1}
        defaultValue={roomType?.maxAdults ?? 2}
      />
      <RowInput
        {...people}
        label={t('Max children')}
        name="maxChildren"
        min={0}
        defaultValue={roomType?.maxChildren ?? 0}
      />
    </PanelSection>
  );
};

export const Details = ({
  roomType,
  propertyId,
  hideDescription,
}: {
  roomType?: RoomType;
  propertyId?: string;
  hideDescription?: boolean;
}) => {
  const { t } = useTranslation('pms');

  return (
    <>
      <RowsNameCode name={roomType?.name} code={roomType?.code} />
      {!roomType && <PropertyInput value={propertyId} />}
      <RowInput
        label={t('Beds')}
        icon={FIELD_ICONS.room}
        name="bedConfiguration"
        defaultValue={roomType?.bedConfiguration}
      />
      <RowInput
        label={t('Size')}
        icon={FIELD_ICONS.size}
        hint={t('room-size-hint', 'Floor area, in whole square metres')}
        name="sizeSqm"
        type="number"
        min={1}
        max={10000}
        step={1}
        unit="m²"
        defaultValue={roomType?.sizeSqm ?? undefined}
      />
      {roomType && (
        <RowSelect
          label={t('Status')}
          icon={FIELD_ICONS.status}
          name="status"
          options={ROOM_TYPE_STATUSES}
          defaultValue={roomType?.status ?? 'active'}
        />
      )}
      <RowInput
        label={t('Amenities')}
        icon={FIELD_ICONS.amenities}
        name="amenities"
        hint={t('comma-separated', 'Separate with commas')}
        defaultValue={roomType?.amenities.join(', ')}
      />
      {!hideDescription && (
        <RowTextarea
          label={t('Description')}
          icon={FIELD_ICONS.description}
          name="description"
          rows={2}
          defaultValue={roomType?.description}
        />
      )}
    </>
  );
};
