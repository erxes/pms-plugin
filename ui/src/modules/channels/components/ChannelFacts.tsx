import { IconAlertTriangle, IconHistory, IconRefresh, IconWorldShare } from '@tabler/icons-react';
import { useTranslation } from 'react-i18next';
import { DateTimeText } from '~/components/Cells.tsx';
import { DetailRow, DetailSection } from '~/components/Panel.tsx';
import { StatusBadge } from '~/components/StatusBadge.tsx';
import { FIELD_ICONS } from '~/lib/fieldIcons.ts';
import type { ChannelDetail } from '@/channels/types/channel.ts';
import { otaName } from '@/channels/utils/otaNames.ts';
import { Copyable } from '@/settings/components/website/InfoRow.tsx';

/** A connection's state: what it sells on, and when it last talked to the channel manager. */
export const ChannelFacts = ({ channel }: { channel: ChannelDetail }) => {
  const { t } = useTranslation('pms');

  const at = (value: Date | null) =>
    value && <DateTimeText value={value} propertyId={channel.propertyId} />;

  return (
    <DetailSection title={t('Connection')}>
      {channel.status === 'mapping' && (
        <p className="px-2 pb-2 text-sm text-muted-foreground">
          {t(
            'channel-mapping-hint',
            'Pick the Channex room and rate for each of yours in Mapping, then activate.',
          )}
        </p>
      )}
      <DetailRow label={t('Property')} icon={FIELD_ICONS.property}>
        {channel.propertyName}
      </DetailRow>
      <DetailRow label={t('Status')} icon={FIELD_ICONS.status}>
        <StatusBadge status={channel.status} />
      </DetailRow>
      <DetailRow label={t('OTAs')} icon={IconWorldShare}>
        {channel.channels.map((code) => otaName(code)).join(', ')}
      </DetailRow>
      <DetailRow label={t('Channex property')} icon={FIELD_ICONS.code}>
        <Copyable value={channel.externalId} />
      </DetailRow>
      <DetailRow label={t('Last sent')} icon={IconRefresh}>
        {at(channel.syncedAt)}
      </DetailRow>
      <DetailRow label={t('Last sent in full')} icon={IconRefresh}>
        {at(channel.fullSyncAt)}
      </DetailRow>
      <DetailRow label={t('Bookings last checked')} icon={IconHistory}>
        {at(channel.pulledAt)}
      </DetailRow>
      <DetailRow label={t('Selling since')} icon={FIELD_ICONS.date}>
        {at(channel.activatedAt)}
      </DetailRow>
      {channel.errorSince && (
        <DetailRow label={t('Failing since')} icon={IconAlertTriangle}>
          {at(channel.errorSince)}
          <span className="w-full text-destructive">{channel.lastError}</span>
        </DetailRow>
      )}
    </DetailSection>
  );
};
