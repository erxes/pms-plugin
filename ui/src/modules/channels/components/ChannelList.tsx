import { IconAlertTriangle, IconRefresh, IconWorldShare } from '@tabler/icons-react';
import { useQuery } from '@tanstack/react-query';
import { type RecordTableColumnDef, useOpenRecord } from 'erxes-ui';
import { useTranslation } from 'react-i18next';
import { DateTimeText } from '~/components/Cells.tsx';
import {
  column,
  CursorTable,
  moreColumn,
  NameCell,
  StatusCell,
  TextCell,
} from '~/components/RecordList.tsx';
import { FIELD_ICONS } from '~/lib/fieldIcons.ts';
import { RECORDS } from '~/lib/records.ts';
import { orpc } from '~/orpc.ts';
import type { ChannelListed } from '@/channels/types/channel.ts';
import { otaName } from '@/channels/utils/otaNames.ts';

const useColumns = (onOpen: (id: string) => void): RecordTableColumnDef<ChannelListed>[] => {
  const { t } = useTranslation('pms');

  return [
    moreColumn<ChannelListed>(onOpen),
    column<ChannelListed>('property', t('Property'), FIELD_ICONS.property, 220, (row) => (
      <NameCell onOpen={() => onOpen(row.id)}>{row.propertyName}</NameCell>
    )),
    column<ChannelListed>('status', t('Status'), FIELD_ICONS.status, 120, (row) => (
      <StatusCell status={row.status} />
    )),
    column<ChannelListed>('channels', t('OTAs'), IconWorldShare, 220, (row) => (
      <TextCell>{row.channels.map((code) => otaName(code)).join(', ')}</TextCell>
    )),
    column<ChannelListed>('syncedAt', t('Last sent'), IconRefresh, 170, (row) => (
      <TextCell>
        <DateTimeText value={row.syncedAt} propertyId={row.propertyId} />
      </TextCell>
    )),
    column<ChannelListed>('attention', t('Needs attention'), IconAlertTriangle, 140, (row) => (
      <TextCell align="end">{row.attention || ''}</TextCell>
    )),
    column<ChannelListed>('lastError', t('Last error'), IconAlertTriangle, 260, (row) => (
      <TextCell>{row.errorSince ? row.lastError : ''}</TextCell>
    )),
  ];
};

/** The property's connections, failing ones included: a row opens its connection. */
export const ChannelList = ({ propertyId }: { propertyId: string }) => {
  const { t } = useTranslation('pms');
  const { open } = useOpenRecord();
  const connections = useQuery(orpc.channel.list.queryOptions({ input: { propertyId } }));

  return (
    <CursorTable
      columns={useColumns((id) => open({ contentType: RECORDS.channel.type, contentId: id }))}
      rows={connections.data ?? []}
      loading={connections.isPending}
      error={connections.error}
      tableId="pms_channels"
      empty={{
        title: t('no-channels', 'No property is connected yet'),
        hint: t(
          'no-channels-hint',
          'Connect a property to send its prices and rooms to the OTAs Channex sells it on.',
        ),
      }}
    />
  );
};
