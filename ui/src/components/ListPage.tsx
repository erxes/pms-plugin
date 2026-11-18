import { memberQueries } from '@erxes/core-contract/client';
import { IconPlus } from '@tabler/icons-react';
import {
  Button,
  ListFilter,
  PageContainer,
  type TListFilterField,
  type TCheckedListType,
  useOpenRecord,
  ViewBar,
} from 'erxes-ui';
import type { ElementType, ReactNode } from 'react';
import { Header } from './Page.tsx';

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
  icon: ElementType;
  title: string;
  allLabel: string;
  recordType: TCheckedListType<T>;
  id: string;
  fields: TListFilterField[];
  count?: number;
  capped?: boolean;
  action?: ReactNode;
  children: ReactNode;
}) => (
  <PageContainer>
    <Header icon={icon} crumbs={[{ label: title }]} actions={action} />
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
    {children}
  </PageContainer>
);

export const AddButton = ({
  recordType,
  defaults,
  children,
}: {
  recordType: string;
  defaults?: Record<string, unknown>;
  children: string;
}) => {
  const { openNew } = useOpenRecord();

  return (
    <Button onClick={() => openNew(recordType, defaults)}>
      <IconPlus />
      {children}
    </Button>
  );
};
