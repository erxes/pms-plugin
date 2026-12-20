import { IconHistory } from '@tabler/icons-react';
import { useAccess } from '~/lib/access.tsx';
import { useAfterChange } from '~/lib/mutate.ts';
import { useMutation, useInfiniteQuery } from '@tanstack/react-query';
import { Button, cn, type TRecordSlotProps } from 'erxes-ui';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { DateTimeText } from '~/components/Cells.tsx';
import { type DayRange, RowRange } from '~/components/DateRows.tsx';
import { RowSelect, RowSwitch } from '~/components/Panel.tsx';
import { RecordRows } from '~/components/RecordRows.tsx';
import { StatusBadge } from '~/components/StatusBadge.tsx';
import { TabBody, tabRowSize } from '~/components/TabBody.tsx';
import { FIELD_ICONS } from '~/lib/fieldIcons.ts';
import { pick } from '~/lib/form.ts';
import { useLabel } from '~/lib/format.ts';
import { orpc } from '~/orpc.ts';
import { MESSAGE_KINDS } from '@/channels/constants/channelOptions.ts';
import { useChannel } from '@/channels/hooks/useChannel.ts';
import type { ChannelMessage } from '@/channels/types/channel.ts';

const ALL = 'all';
const KINDS = [ALL, ...MESSAGE_KINDS] as const;

interface Filter {
  kind: (typeof KINDS)[number];
  failed: boolean;
  range: DayRange;
}

/** One call to or from the channel manager: what it was, how it went, and how long it took. */
const MessageLine = ({
  message,
  propertyId,
  connectionId,
}: {
  connectionId: string;
  message: ChannelMessage;
  propertyId?: string;
}) => {
  const { t } = useTranslation('pms');
  const label = useLabel();
  const { can } = useAccess();
  const retry = useMutation(orpc.channelBooking.importRevision.mutationOptions(useAfterChange()));
  const revisionId = message.externalId;

  const facts = [
    message.direction === 'out' ? t('message-out', 'Sent') : t('message-in', 'Received'),
    message.httpStatus && `HTTP ${message.httpStatus}`,
    message.cells > 0 && t('message-cells', '{{count}} cells', { count: message.cells }),
    t('message-duration', '{{ms}} ms', { ms: message.durationMs }),
  ].filter(Boolean);

  return (
    <li className={cn('flex flex-col gap-0.5 rounded-md', tabRowSize)}>
      <span className="flex min-w-0 items-center gap-2">
        <StatusBadge status={message.result} />
        <span className="min-w-0 flex-1 truncate font-medium">{label(message.kind)}</span>
        <span className="flex-none text-muted-foreground">
          <DateTimeText value={message.createdAt} propertyId={propertyId} />
        </span>
      </span>
      <span className="text-muted-foreground">{facts.join(' · ')}</span>
      {message.externalId && (
        <span className="text-muted-foreground">
          {t('message-task', 'Task ID')}{' '}
          <span className="font-mono select-all wrap-anywhere">{message.externalId}</span>
        </span>
      )}
      {message.error && (
        <span className="wrap-anywhere text-destructive-text">{message.error}</span>
      )}
      {message.result === 'dead' &&
        message.kind === 'bookings' &&
        revisionId &&
        can('pms.channel.manage') && (
          <Button
            variant="outline"
            disabled={retry.isPending || retry.data?.state === 'applied'}
            onClick={() => retry.mutate({ connectionId, revisionId })}
          >
            {t('Retry import')}
          </Button>
        )}
    </li>
  );
};

const Filters = ({ filter, onChange }: { filter: Filter; onChange: (next: Filter) => void }) => {
  const { t } = useTranslation('pms');

  return (
    <div className="flex flex-col gap-1">
      <RowSelect
        label={t('Kind')}
        icon={FIELD_ICONS.type}
        name="kind"
        options={KINDS}
        names={{ [ALL]: t('All kinds') }}
        defaultValue={filter.kind}
        onChange={(value) => onChange({ ...filter, kind: pick(KINDS, value, ALL) })}
      />
      <RowSwitch
        label={t('Only failed')}
        icon={IconHistory}
        name="failed"
        checked={filter.failed}
        onCheckedChange={(failed) => onChange({ ...filter, failed })}
      />
      <RowRange
        label={t('Dates')}
        icon={FIELD_ICONS.date}
        names={['from', 'to']}
        openEnded
        value={filter.range}
        onChange={(range) => onChange({ ...filter, range })}
      />
    </div>
  );
};

/** Every call between PMS and the channel manager for a connection, newest first. */
export const ChannelLog = ({ contentId }: TRecordSlotProps) => {
  const { t } = useTranslation('pms');
  const channel = useChannel(contentId);

  const [filter, setFilter] = useState<Filter>({
    kind: ALL,
    failed: false,
    range: { from: '', to: '' },
  });

  const messages = useInfiniteQuery(
    orpc.channel.messages.infiniteOptions({
      input: (cursor: string | undefined) => ({
        id: contentId,
        cursor,
        kind: filter.kind === ALL ? undefined : filter.kind,
        failed: filter.failed || undefined,
        from: filter.range.from || undefined,
        to: filter.range.to || undefined,
      }),
      initialPageParam: undefined,
      getNextPageParam: (page) => page.nextCursor ?? undefined,
    }),
  );

  const rows = messages.data?.pages.flatMap((page) => page.items) ?? [];

  return (
    <TabBody>
      <Filters filter={filter} onChange={setFilter} />
      <RecordRows
        loading={messages.isPending}
        error={messages.error}
        empty={rows.length === 0 && t('no-channel-messages', 'Nothing was sent or received')}
        icon={IconHistory}
        hint={t(
          'no-channel-messages-hint',
          'Every price, room count and booking passed to Channex shows here.',
        )}
      >
        {rows.map((message) => (
          <MessageLine
            connectionId={contentId}
            key={message.id}
            message={message}
            propertyId={channel.data?.propertyId}
          />
        ))}
      </RecordRows>
      {messages.hasNextPage && (
        <Button
          variant="secondary"
          disabled={messages.isFetchingNextPage}
          onClick={() => void messages.fetchNextPage()}
        >
          {t('Show more')}
        </Button>
      )}
    </TabBody>
  );
};
