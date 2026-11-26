import { IconBed, IconCategory } from '@tabler/icons-react';
import { buttonVariants, Empty } from 'erxes-ui';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';

export const NoInventory = ({ hasTypes }: { hasTypes: boolean }) => {
  const { t } = useTranslation('pms');
  const Icon = hasTypes ? IconBed : IconCategory;

  return (
    <Empty className="min-h-64 flex-1">
      <Empty.Header>
        <Empty.Media variant="icon">
          <Icon />
        </Empty.Media>
        <Empty.Title>{hasTypes ? t('No rooms yet') : t('No room types yet')}</Empty.Title>
        <Empty.Description>
          {hasTypes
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
      <Empty.Content>
        <Link
          to={hasTypes ? '/pms/settings/rooms' : '/pms/settings/room-types'}
          className={buttonVariants({ variant: 'default' })}
        >
          {hasTypes ? t('Rooms') : t('Room types')}
        </Link>
      </Empty.Content>
    </Empty>
  );
};
