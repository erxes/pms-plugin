import { IconPlus } from '@tabler/icons-react';
import { Button, Skeleton, useOpenRecord } from 'erxes-ui';
import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';

const Note = ({ children }: { children: ReactNode }) => (
  <p className="px-2 py-1 text-xs text-muted-foreground">{children}</p>
);

export const RecordRows = ({
  loading,
  error,
  empty,
  children,
}: {
  loading: boolean;
  error: { message: string } | null;
  empty: boolean;
  children: ReactNode;
}) => {
  const { t } = useTranslation('pms');

  if (loading) return <Skeleton className="mx-2 h-8" />;

  if (error) return <Note>{error.message}</Note>;

  if (empty) return <Note>{t('None yet')}</Note>;

  return <ul className="flex flex-col">{children}</ul>;
};

export const RecordRow = ({
  contentType,
  contentId,
  name,
  amount,
  status,
  date,
}: {
  contentType: string;
  contentId: string;
  name: string;
  amount?: ReactNode;
  status?: ReactNode;
  date?: ReactNode;
}) => {
  const { open } = useOpenRecord();

  return (
    <li>
      <button
        type="button"
        aria-label={name}
        onClick={() => open({ contentType, contentId })}
        className="flex w-full flex-col gap-0.5 rounded-sm px-2 py-1.5 text-left text-xs hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
      >
        <span className="flex w-full min-w-0 items-center gap-2">
          <span className="truncate font-medium">{name}</span>
          <span className="ml-auto flex-none tabular-nums">{amount}</span>
        </span>
        <span className="flex w-full min-w-0 items-center gap-2 text-muted-foreground">
          <span className="truncate">{status}</span>
          <span className="ml-auto flex-none">{date}</span>
        </span>
      </button>
    </li>
  );
};

export const AddRow = ({
  recordType,
  defaults,
  children,
}: {
  recordType: string;
  defaults: Record<string, unknown>;
  children: string;
}) => {
  const { openNew } = useOpenRecord();

  return (
    <Button
      variant="ghost"
      size="sm"
      className="self-start"
      onClick={() => openNew(recordType, defaults)}
    >
      <IconPlus />
      {children}
    </Button>
  );
};
