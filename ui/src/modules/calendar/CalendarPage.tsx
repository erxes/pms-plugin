import { IconCalendar, IconChevronLeft, IconChevronRight } from '@tabler/icons-react';
import { useQuery } from '@tanstack/react-query';
import { Button } from 'erxes-ui';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { DayText } from '~/components/Cells.tsx';
import { type ActiveProperty, ErrorText, ScopedPage } from '~/components/Page.tsx';
import { addDays, nightsOf } from '@pms/api/dates';
import { hotelDay } from '~/lib/format.ts';
import { orpc } from '~/orpc.ts';
import { CalendarGrid } from './CalendarGrid.tsx';

const DAYS = 14;

const PropertyCalendar = ({ property }: { property: ActiveProperty }) => {
  const { t } = useTranslation('pms');
  const [from, setFrom] = useState(() => hotelDay(property.timezone));
  const to = addDays(from, DAYS);

  const grid = useQuery(
    orpc.calendar.grid.queryOptions({ input: { propertyId: property.id, from, to } }),
  );

  return (
    <div className="flex flex-col gap-3 p-4">
      <div className="flex flex-wrap items-center gap-2">
        <Button
          variant="outline"
          size="icon"
          aria-label={t('Previous')}
          onClick={() => setFrom(addDays(from, -DAYS))}
        >
          <IconChevronLeft />
        </Button>
        <Button variant="outline" onClick={() => setFrom(hotelDay(property.timezone))}>
          {t('Today')}
        </Button>
        <Button
          variant="outline"
          size="icon"
          aria-label={t('Next')}
          onClick={() => setFrom(addDays(from, DAYS))}
        >
          <IconChevronRight />
        </Button>
        <span className="text-sm text-muted-foreground">
          <DayText value={from} /> – <DayText value={addDays(to, -1)} />
        </span>
      </div>
      <ErrorText error={grid.error} />
      {grid.isPending && <p className="text-sm text-muted-foreground">{t('Loading…')}</p>}
      {grid.data && <CalendarGrid grid={grid.data} from={from} days={nightsOf(from, to)} />}
    </div>
  );
};

export const CalendarPage = () => {
  const { t } = useTranslation('pms');

  return (
    <ScopedPage icon={IconCalendar} crumbs={[{ label: t('Calendar') }]}>
      {(property) => <PropertyCalendar key={property.id} property={property} />}
    </ScopedPage>
  );
};
