import { IconLayoutBoard } from '@tabler/icons-react';
import type { TRecordSlotProps } from 'erxes-ui';
import { useTranslation } from 'react-i18next';
import { DetailSection, Loaded } from '~/components/Panel.tsx';
import { AddRow, RecordRow, RecordRows } from '~/components/RecordRows.tsx';
import { useAccess } from '~/lib/access.tsx';
import { RECORDS } from '~/lib/records.ts';
import { useHalls, useOutlet } from '@/restaurant/hooks/useRestaurant.ts';
import type { Outlet } from '@/restaurant/types.ts';

/** Where a hall's floor plan is drawn. */
export const hallPath = (id: string) => `/pms/halls/${encodeURIComponent(id)}`;

const HallsOf = ({ outlet }: { outlet: Outlet }) => {
  const { t } = useTranslation('pms');
  const { can } = useAccess();
  const halls = useHalls(outlet.id);

  return (
    <DetailSection title={t('Halls')}>
      <RecordRows
        loading={halls.isPending}
        error={halls.error}
        empty={halls.data?.length === 0 && t('no-halls', 'No halls yet')}
        icon={IconLayoutBoard}
        hint={t('outlet-halls-empty-hint', 'A hall holds the tables guests sit and book at.')}
      >
        {halls.data?.map((hall) => (
          <RecordRow
            key={hall.id}
            contentType={RECORDS.hall.type}
            contentId={hall.id}
            name={hall.name}
            amount={t('{{count}} tables', { count: hall.tables })}
            status={t('{{count}} seats', { count: hall.seats })}
          />
        ))}
      </RecordRows>
      {can('pms.hall.manage') && (
        <AddRow recordType={RECORDS.hall.type} defaults={{ outletId: outlet.id }}>
          {t('Add a hall')}
        </AddRow>
      )}
    </DetailSection>
  );
};

/** The outlet's halls, each opening as a record with its floor plan. */
export const OutletHalls = ({ contentId }: TRecordSlotProps) => (
  <Loaded query={useOutlet(contentId)}>{(outlet) => <HallsOf outlet={outlet} />}</Loaded>
);
