import { IconSettings, IconTags } from '@tabler/icons-react';
import { useQuery } from '@tanstack/react-query';
import { PageContainer } from 'erxes-ui';
import { useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import { Header } from '~/components/Page.tsx';
import { CursorTable, ListPageContext } from '~/components/RecordList.tsx';
import { useAccess } from '~/lib/access.tsx';
import { orpc } from '~/orpc.ts';
import { AddTag } from '@/reservations/components/tags/AddTag.tsx';
import { useTagColumns } from '@/reservations/components/tags/tagColumns.tsx';

/**
 * The organisation's reservation tags: one list for every property, with how many of the member's
 * reservations carry each. Who works in every property adds, renames and deletes them.
 */
export const TagsPage = () => {
  const { t } = useTranslation('pms');
  const { can, allProperties } = useAccess();
  const manages = can('pms.reservation.manage') && allProperties;
  const tags = useQuery(orpc.reservation.listTags.queryOptions({ input: {} }));
  const columns = useTagColumns(manages);

  // The table's empty state offers the same action as the header.
  const page = useMemo(
    () => ({ icon: IconTags, action: manages ? <AddTag /> : undefined }),
    [manages],
  );

  const rows = tags.data?.data ?? [];

  return (
    <PageContainer>
      <Header
        icon={IconSettings}
        crumbs={[{ label: t('Settings'), to: '/pms/settings' }, { label: t('Tags') }]}
        actions={rows.length ? page.action : undefined}
      />
      <ListPageContext value={page}>
        <CursorTable
          tableId="pms-reservation-tags"
          columns={columns}
          rows={rows}
          loading={tags.isPending}
          error={tags.error}
          empty={{
            title: t('No tags yet'),
            hint: t('Tags mark reservations, such as VIP or a late arrival, to find them later.'),
          }}
        />
      </ListPageContext>
    </PageContainer>
  );
};
