import { IconArrowsLeftRight } from '@tabler/icons-react';
import { useQuery } from '@tanstack/react-query';
import { Spinner, type TRecordSlotProps } from 'erxes-ui';
import { useTranslation } from 'react-i18next';
import { Blank } from '~/components/Blank.tsx';
import { ErrorText } from '~/components/Page.tsx';
import { Loaded } from '~/components/Panel.tsx';
import { TabBody } from '~/components/TabBody.tsx';
import { useAccess } from '~/lib/access.tsx';
import { orpc } from '~/orpc.ts';
import { MappingForm } from '@/channels/components/MappingForm.tsx';
import { useChannel, useListingPack } from '@/channels/hooks/useChannel.ts';
import type { ChannelDetail } from '@/channels/types/channel.ts';
import { mappingRows } from '@/channels/utils/mappingRows.ts';

const Mapping = ({ channel }: { channel: ChannelDetail }) => {
  const { t } = useTranslation('pms');
  const { can } = useAccess();
  const products = useQuery(orpc.channel.products.queryOptions({ input: { id: channel.id } }));

  const pack = useListingPack(channel.propertyId);

  const error = products.error ?? pack.error;

  if (error) return <ErrorText error={error} />;

  if (!products.data || !pack.data) return <Spinner area="lg" />;

  if (!products.data.roomTypes.length) {
    return (
      <Blank
        icon={IconArrowsLeftRight}
        title={t('no-channex-rooms', 'Channex has no room types for this property')}
        hint={t('no-channex-rooms-hint', 'Add them on Channex, then come back to pair them.')}
      />
    );
  }

  // A save writes new maps, so the form starts again from what was saved.
  const saved = [...channel.roomMaps, ...channel.rateMaps].map((map) => map.id).join();

  return (
    <MappingForm
      key={saved}
      channelId={channel.id}
      rows={mappingRows(pack.data, channel)}
      products={products.data}
      readOnly={!can('pms.channel.manage')}
    />
  );
};

/** The connection's Mapping tab. */
export const ChannelMapping = ({ contentId }: TRecordSlotProps) => (
  <TabBody>
    <Loaded query={useChannel(contentId)}>{(channel) => <Mapping channel={channel} />}</Loaded>
  </TabBody>
);
