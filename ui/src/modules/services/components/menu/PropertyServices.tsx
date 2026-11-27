import { IconBellRinging } from '@tabler/icons-react';
import { useQuery } from '@tanstack/react-query';
import { editorText, type TRecordSlotProps } from 'erxes-ui';
import { useTranslation } from 'react-i18next';
import { Money } from '~/components/Cells.tsx';
import { AddRow, RecordRow, RecordRows } from '~/components/RecordRows.tsx';
import { StatusBadge } from '~/components/StatusBadge.tsx';
import { useAccess } from '~/lib/access.tsx';
import { RECORDS } from '~/lib/records.ts';
import { orpc } from '~/orpc.ts';
import { TabBody } from '~/components/TabBody.tsx';

/** A property's menu of services guests can order during a stay. */
export const PropertyServices = ({ contentId }: TRecordSlotProps) => {
  const { t } = useTranslation('pms');
  const { can } = useAccess();
  const input = { propertyId: contentId };
  const menu = useQuery(orpc.service.list.queryOptions({ input }));
  const lines = menu.data ?? [];

  return (
    <TabBody>
      <RecordRows
        loading={menu.isPending}
        error={menu.error}
        empty={!lines.length && t('No services yet')}
        icon={IconBellRinging}
        hint={t(
          'no-services-hint',
          'Add what guests can order during a stay: a massage, the pool, a sauna.',
        )}
      >
        {lines.map((line) => (
          <RecordRow
            key={line.id}
            contentType={RECORDS.service.type}
            contentId={line.id}
            name={line.name}
            amount={<Money amount={line.price} currency={line.currency} />}
            status={<StatusBadge status={line.active ? 'active' : 'inactive'} />}
            date={editorText(line.description)}
          />
        ))}
      </RecordRows>
      {can('pms.service.manage') && (
        <AddRow recordType={RECORDS.service.type} defaults={{ propertyId: contentId }}>
          {t('Add service')}
        </AddRow>
      )}
    </TabBody>
  );
};
