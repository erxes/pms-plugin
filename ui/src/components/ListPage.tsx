import { memberQueries } from '@erxes/core-contract/client';
import { IconPlus } from '@tabler/icons-react';
import {
  Button,
  ListFilter,
  PageContainer,
  type TListFilterField,
  type TCheckedListType,
  useListFilterParams,
  useOpenRecord,
  ViewBar,
} from 'erxes-ui';
import { type ComponentProps, type ComponentType, type ReactNode, useMemo } from 'react';
import { Header } from './Page.tsx';
import { ListPageContext } from './RecordList.tsx';

export const ListPage = <const T extends string>({
  icon,
  title,
  allLabel,
  recordType,
  id,
  fields,
  count,
  capped,
  action,
  children,
}: {
  icon: ComponentType<{ className?: string }>;
  title: string;
  allLabel: string;
  recordType: TCheckedListType<T>;
  id: string;
  fields: TListFilterField[];
  count?: number;
  capped?: boolean;
  action?: ReactNode;
  children: ReactNode;
}) => {
  const { filter, search } = useListFilterParams();
  const empty = count === 0 && !filter && !search;

  // The table's empty state shows the page's icon and offers the same action as its header.
  const page = useMemo(() => ({ icon, action }), [icon, action]);

  return (
    <PageContainer>
      <Header icon={icon} crumbs={[{ label: title }]} actions={empty ? undefined : action} />
      <ViewBar recordType={recordType} allLabel={allLabel}>
        <ListFilter
          id={id}
          recordType={recordType}
          fields={fields}
          members={memberQueries}
          totalCount={count}
          totalCapped={capped}
        />
      </ViewBar>
      <ListPageContext value={page}>{children}</ListPageContext>
    </PageContainer>
  );
};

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

  return (
    <Button variant={variant} onClick={() => openNew(recordType, defaults)}>
      <IconPlus />
      {children}
    </Button>
  );
};
