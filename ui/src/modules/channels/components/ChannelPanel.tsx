import type { TRecordSlotProps } from 'erxes-ui';
import { WithActions } from '~/components/Actions.tsx';
import { RecordNotes } from '~/components/RecordNotes.tsx';
import { Loaded, PanelTitle } from '~/components/Panel.tsx';
import { ChannelFacts } from '@/channels/components/ChannelFacts.tsx';
import { useChannel } from '@/channels/hooks/useChannel.ts';
import { useChannelActions } from '@/channels/hooks/useChannelActions.ts';
import type { ChannelDetail as Channel } from '@/channels/types/channel.ts';

export const ChannelTitle = ({ contentId }: TRecordSlotProps) => {
  const query = useChannel(contentId);

  return (
    <PanelTitle loading={query.isPending} error={query.error} status={query.data?.status}>
      {query.data?.propertyName}
    </PanelTitle>
  );
};

const Overview = ({ channel }: { channel: Channel }) => (
  <WithActions
    actions={useChannelActions(channel)}
    top={
      <RecordNotes subject={{ type: 'channel', id: channel.id }} propertyId={channel.propertyId} />
    }
  >
    <ChannelFacts channel={channel} />
  </WithActions>
);

export const ChannelDetail = ({ contentId }: TRecordSlotProps) => (
  <Loaded query={useChannel(contentId)}>{(channel) => <Overview channel={channel} />}</Loaded>
);
