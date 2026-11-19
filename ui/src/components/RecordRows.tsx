import { IconPlus } from '@tabler/icons-react';
import { Button, Skeleton, useOpenRecord } from 'erxes-ui';
import { type ReactNode, useId } from 'react';
import { useTranslation } from 'react-i18next';
import { ErrorMessage } from '~/lib/errors.ts';

/** A line of muted text in a tab, where its rows would be. */
export const Note = ({ children }: { children: ReactNode }) => (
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

  if (error)
    return (
      <Note>
        <ErrorMessage error={error} />
      </Note>
    );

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
  const id = useId();

  // The button reads as everything it shows, so a voice command can name any part of it. The
  // spaces keep its text the same as its name; the flex layout ignores them.
  return (
    <li>
      <button
        type="button"
        aria-labelledby={`${id}-name ${id}-amount ${id}-status ${id}-date`}
        onClick={() => open({ contentType, contentId })}
        className="flex w-full flex-col gap-0.5 rounded-sm px-2 py-1.5 text-left text-xs hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
      >
        <span className="flex w-full min-w-0 items-center gap-2">
          <span id={`${id}-name`} className="truncate font-medium">
            {name}
          </span>{' '}
          <span id={`${id}-amount`} className="ml-auto flex-none tabular-nums">
            {amount}
          </span>
        </span>{' '}
        <span className="flex w-full min-w-0 items-center gap-2 text-muted-foreground">
          <span id={`${id}-status`} className="truncate">
            {status}
          </span>{' '}
          <span id={`${id}-date`} className="ml-auto flex-none">
            {date}
          </span>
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
