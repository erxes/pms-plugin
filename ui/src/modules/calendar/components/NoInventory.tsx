import type { ActiveProperty } from '~/components/Page.tsx';
import { OpeningRooms } from './OpeningRooms.tsx';
import { IconPlus } from '@tabler/icons-react';
import { Button, Empty, useOpenRecord } from 'erxes-ui';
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
    <Empty className="min-h-64 flex-1">
      <Empty.Header>
        <Empty.Media variant="icon">
          <Icon />
        </Empty.Media>
        <Empty.Title>{hasTypes ? t('No rooms yet') : t('No room types yet')}</Empty.Title>
        <Empty.Description>
          {!allowed
            ? t('setup-ask-manager', 'A manager sets this up in Settings.')
            : hasTypes
              ? t(
                  'calendar-add-rooms',
                  'Add rooms to see them on the calendar and book their free nights.',
                )
              : t(
                  'calendar-no-room-types',
                  'The calendar lists the rooms of each room type. Add a room type, then its rooms.',
                )}
        </Empty.Description>
      </Empty.Header>
      {allowed && (
        <Empty.Content>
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
        </Empty.Content>
      )}
    </Empty>
  );
};
