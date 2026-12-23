import type { ActiveProperty } from '~/components/Page.tsx';
import { OpeningRooms } from './OpeningRooms.tsx';
import { IconPlus } from '@tabler/icons-react';
import { Button, useOpenRecord } from 'erxes-ui';
import { AreaEmpty } from '~/components/Blank.tsx';
import { useTranslation } from 'react-i18next';
import { useAccess } from '~/lib/access.tsx';
import { FIELD_ICONS } from '~/lib/fieldIcons.ts';
import { RECORDS } from '~/lib/records.ts';

/** A property with nothing to chart: its first room type, then its first room. */
export const NoInventory = ({
  property,
  days,
  today,
  hasTypes,
}: {
  property: ActiveProperty;
  days: string[];
  today: string;
  hasTypes: boolean;
}) => {
  const { t } = useTranslation('pms');
  const { can, readOnly } = useAccess();
  const { openNew } = useOpenRecord();
  const Icon = hasTypes ? FIELD_ICONS.room : FIELD_ICONS.roomType;
  const allowed = can(hasTypes ? 'pms.room.manage' : 'pms.property.manage');

  if (!hasTypes && !readOnly && can(['pms.property.manage', 'pms.room.manage'])) {
    return (
      <OpeningRooms
        property={property}
        days={days}
        today={today}
        canPrice={can('pms.rate.manage')}
      />
    );
  }

  return (
    <AreaEmpty
      icon={Icon}
      title={hasTypes ? t('No rooms yet') : t('No room types yet')}
      hint={
        !allowed
          ? t('setup-ask-manager', 'A manager sets this up in Settings.')
          : hasTypes
            ? t(
                'calendar-add-rooms',
                'Add rooms to see them on the calendar and book their free nights.',
              )
            : t(
                'calendar-no-room-types',
                'The calendar lists the rooms of each room type. Add a room type, then its rooms.',
              )
      }
      action={
        allowed && (
          <Button
            onClick={() =>
              openNew(hasTypes ? RECORDS.room.type : RECORDS.roomType.type, {
                propertyId: property.id,
              })
            }
          >
            <IconPlus />
            {hasTypes ? t('New room') : t('New room type')}
          </Button>
        )
      }
    />
  );
};
