import { type Icon, IconArrowUpRight, IconPlus } from '@tabler/icons-react';
import { Button, cn, Skeleton, useOpenRecord } from 'erxes-ui';
import { type ReactNode, useId } from 'react';
import { Blank } from './Blank.tsx';
import { ErrorText } from './Page.tsx';
import { tabRowSize } from './TabBody.tsx';

/** A line of muted text in a tab, where its rows would be. */
export const Note = ({ children }: { children: ReactNode }) => (
  <p className="px-2 py-1 text-sm text-muted-foreground">{children}</p>
);

/** A tab's child records. `empty` is what shows when there are none, with `icon` and `hint`. */
export const RecordRows = ({
  loading,
  error,
  empty,
  icon,
  hint,
  children,
}: {
  loading: boolean;
  error: { message: string } | null;
  empty: string | false;
  icon?: Icon;
  hint?: ReactNode;
  children: ReactNode;
}) => {
  if (loading) return <Skeleton className="mx-2 h-8 max-w-sm" />;

  if (error) return <ErrorText error={error} />;

  if (empty) return <Blank icon={icon} title={empty} hint={hint} />;

  return <ul className="divide-y">{children}</ul>;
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
        className={cn(
          'flex w-full flex-col gap-1 rounded-md text-left hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none',
          tabRowSize,
        )}
      >
        <span className="flex w-full min-w-0 items-center gap-2">
          <span id={`${id}-name`} className="min-w-0 font-medium wrap-anywhere">
            {name}
          </span>{' '}
          <span id={`${id}-amount`} className="ml-auto flex-none tabular-nums">
            {amount}
          </span>
          <IconArrowUpRight aria-hidden className="size-4 shrink-0 text-muted-foreground" />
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
