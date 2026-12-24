import { IconTags } from '@tabler/icons-react';
import { useQuery } from '@tanstack/react-query';
import { useListFilterParams, usePageHotkey } from 'erxes-ui';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ListPage } from '~/components/ListPage.tsx';
import { CursorTable } from '~/components/RecordList.tsx';
import { useAccess } from '~/lib/access.tsx';
import { orpc } from '~/orpc.ts';
import { AddTagButton, NewTagRow } from '@/reservations/components/tags/AddTag.tsx';
import { TagsCommandBar } from '@/reservations/components/tags/TagsCommandBar.tsx';
import { useTagColumns } from '@/reservations/components/tags/tagColumns.tsx';

const TYPE = 'pms:reservation_tag';

/**
 * The organisation's reservation tags: one list for every property, with how many of the member's
 * reservations carry each. Who works in every property adds, recolours, renames and deletes them.
 */
export const TagsPage = () => {
  const { t } = useTranslation('pms');
  const { can, allProperties } = useAccess();
  const manages = can('pms.reservation.manage') && allProperties;
  const { search } = useListFilterParams();
  const tags = useQuery(orpc.reservation.listTags.queryOptions({ input: { search } }));
  const columns = useTagColumns(manages);
  const [adding, setAdding] = useState(false);

  usePageHotkey('c', () => setAdding(true), { when: () => manages });

  const rows = tags.data?.data ?? [];

  return (
    <ListPage
      icon={IconTags}
      title={t('Tags')}
      allLabel={t('All tags')}
      recordType={TYPE}
      id="pms-reservation-tags"
      fields={[]}
      count={tags.data ? rows.length : undefined}
      action={manages && !adding && <AddTagButton onClick={() => setAdding(true)} />}
    >
      {adding && <NewTagRow count={rows.length} onClose={() => setAdding(false)} />}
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
      >
        {manages && <TagsCommandBar rows={rows} />}
      </CursorTable>
    </ListPage>
  );
};
