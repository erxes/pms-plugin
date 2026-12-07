import { memberQueries } from '@erxes/core-contract/client';
import { IconPlus, IconSettings } from '@tabler/icons-react';
import {
  Button,
  ListFilter,
  PageContainer,
  type TListFilterField,
  type TCheckedListType,
  useListFilterParams,
  useOpenRecord,
  usePageHotkey,
  ViewBar,
} from 'erxes-ui';
import { type ComponentProps, type ComponentType, type ReactNode, useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import { useLocation } from 'react-router-dom';
import { Header } from './Page.tsx';
import { ListPageContext } from './RecordList.tsx';

export const ListPage = <const T extends string>({
  icon,
  title,
  allLabel,
  recordType,
  id,
  fields,
  tags,
  count,
  action,
  nav,
  display,
  children,
}: {
  icon: ComponentType<{ className?: string }>;
  title: string;
  allLabel: string;
  recordType: TCheckedListType<T>;
  id: string;
  fields: TListFilterField[];
  tags?: ComponentProps<typeof ListFilter>['tags'];
  count?: number;
  action?: ReactNode;
  /** Links to the page's other sections, after its breadcrumb. */
  nav?: ReactNode;
  /** The list's Display menu, in its filter bar, when it shows other than a table. */
  display?: ReactNode;
  children: ReactNode;
}) => {
  const { t } = useTranslation('pms');
  const { filter, search } = useListFilterParams();
  const empty = count === 0 && !filter && !search;
  // A list set up in Settings reads as one of its pages.
  const inSettings = useLocation().pathname.startsWith('/pms/settings/');

  // The table's empty state shows the page's icon and offers the same action as its header.
  const page = useMemo(() => ({ icon, action }), [icon, action]);

  return (
    <PageContainer>
      <Header
        icon={inSettings ? IconSettings : icon}
        crumbs={
          inSettings
            ? [{ label: t('Settings'), to: '/pms/settings' }, { label: title }]
            : [{ label: title }]
        }
        nav={nav}
        actions={empty ? undefined : action}
      />
      <ViewBar recordType={recordType} allLabel={allLabel}>
        <ListFilter
          id={id}
          recordType={recordType}
          fields={fields}
          members={memberQueries}
          tags={tags}
          totalCount={count}
        >
          {display}
        </ListFilter>
      </ViewBar>
      <ListPageContext value={page}>{children}</ListPageContext>
    </PageContainer>
  );
};

/** A paged list's total, which the API counts on its first page. */
export const totalOf = (data: { pages: { totalCount?: number }[] } | undefined) =>
  data?.pages[0]?.totalCount;

export const AddButton = ({
  recordType,
  defaults,
  variant,
  children,
}: {
  recordType: string;
  defaults?: Record<string, unknown>;
  variant?: ComponentProps<typeof Button>['variant'];
  children: string;
}) => {
  const { openNew } = useOpenRecord();
  const add = () => openNew(recordType, defaults);

  // `C` adds through the page's main button, not a quieter one beside it.
  usePageHotkey('c', add, { when: () => !variant });

  return (
    <Button variant={variant} onClick={add}>
      <IconPlus />
      {children}
    </Button>
  );
};
