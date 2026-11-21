import { IconClockEdit } from '@tabler/icons-react';
import { Button } from 'erxes-ui';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { TabBody } from '~/components/TabBody.tsx';
import { useAccess } from '~/lib/access.tsx';
import { useHotelToday } from '~/lib/property.tsx';
import { useServiceHoursText } from '@/services/hooks/menu/useServiceHoursText.ts';
import type { MenuLine } from '@/services/types/menu.ts';
import { ServiceDay } from './ServiceDay.tsx';
import { ServiceWeek } from './ServiceWeek.tsx';
import { ServiceWeekEditor } from './ServiceWeekEditor.tsx';

export const ServiceHoursContent = ({ service }: { service: MenuLine }) => {
  const { t } = useTranslation('pms');
  const { can } = useAccess();
  const summary = useServiceHoursText()(service);
  const [editing, setEditing] = useState(false);
  const today = useHotelToday(service.propertyId);
  const [picked, setPicked] = useState('');
  const day = picked || today;

  if (editing && can('pms.service.manage')) {
    return <ServiceWeekEditor service={service} date={day} done={() => setEditing(false)} />;
  }

  return (
    <TabBody>
      <header className="mb-2 flex flex-wrap items-start justify-between gap-2">
        <div>
          <h2 className="text-base font-semibold">{t('Service hours')}</h2>
          <p className="mt-0.5 text-sm text-muted-foreground">{summary || service.timezone}</p>
        </div>
        {can('pms.service.manage') && (
          <Button variant="outline" size="sm" onClick={() => setEditing(true)}>
            <IconClockEdit />
            {t('Edit service hours')}
          </Button>
        )}
      </header>
      <ServiceWeek service={service} day={day} today={today} onDay={setPicked} />
      <ServiceDay service={service} day={day} />
    </TabBody>
  );
};
