import { useMutation } from '@tanstack/react-query';
import { Button, useFormat } from 'erxes-ui';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { RowRange } from '~/components/DateRows.tsx';
import { FIELD_ICONS } from '~/lib/fieldIcons.ts';
import { useChannel } from '@/channels/hooks/useChannel.ts';
import { DayText, Money } from '~/components/Cells.tsx';
import { useAccess } from '~/lib/access.tsx';
import type { Outputs } from '~/lib/api.ts';
import { useAfterChange } from '~/lib/mutate.ts';
import { useErrorText } from '~/lib/errors.ts';
import { orpc } from '~/orpc.ts';

type Difference = Outputs['channelBooking']['reconcile']['differences'][number];

const differenceLabels: Record<Difference['kind'], string> = {
  missing_in_pms: 'Missing in PMS',
  missing_in_channel: 'Missing in channel',
  dates: 'Dates differ',
  room: 'Room types differ',
  amount: 'Amounts or currencies differ',
  cancelled_in_channel: 'Cancelled in channel',
  cancelled_in_pms: 'Cancelled in PMS',
};

const BookingSide = ({
  side,
  label,
  names,
}: {
  side: Difference['pms'];
  label: string;
  names: Map<string, string>;
}) => {
  const { t } = useTranslation('pms');

  if (!side) return null;
  const name = side.roomTypeId ? names.get(side.roomTypeId) : undefined;

  return (
    <p>
      {label} · <DayText value={side.checkIn} /> – <DayText value={side.checkOut} /> ·{' '}
      <Money amount={side.amount} currency={side.currency} /> · {name ?? t('Room type unavailable')}
    </p>
  );
};

export const Reconciliation = ({ connectionId }: { connectionId: string }) => {
  const { t } = useTranslation('pms');
  const { can } = useAccess();
  const format = useFormat();
  const connection = useChannel(connectionId);

  const names = new Map(
    connection.data?.roomMaps.map((room) => [room.roomTypeId, room.roomTypeName]),
  );

  const errorText = useErrorText();
  const [{ from, to }, setRange] = useState({ from: '', to: '' });
  const compare = useMutation(orpc.channelBooking.reconcile.mutationOptions());
  const run = () => compare.mutate({ connectionId, from, to });
  const take = useMutation(orpc.channelBooking.importRevision.mutationOptions(useAfterChange(run)));
  const busy = compare.isPending || take.isPending;

  return (
    <section className="grid gap-3 border-b pb-3 text-sm">
      <h3 className="font-medium">{t('Reconcile OTA bookings')}</h3>
      <p>{t('Arrival dates, up to 31 days')}</p>
      <div className="flex flex-wrap gap-2">
        <RowRange
          icon={FIELD_ICONS.date}
          label={t('Dates')}
          names={['from', 'to']}
          value={{ from, to }}
          onChange={(range) => {
            if (!busy) {
              setRange(range);
              compare.reset();
            }
          }}
        />
        <Button
          disabled={busy || !from || to < from || Date.parse(to) - Date.parse(from) > 30 * 86400000}
          onClick={run}
        >
          {t('Compare bookings')}
        </Button>
      </div>
      {compare.error && <p role="alert">{errorText(compare.error)}</p>}
      {compare.data && (
        <p>
          {t('Bookings checked')} {format.number(compare.data.checked)} · {t('Differences')}{' '}
          {format.number(compare.data.differences.length)}
        </p>
      )}
      {compare.data?.differences.map(
        (
          { kind, externalId, otaReference, ota, reservationNumber, pms, channel, revisionId },
          index,
        ) => (
          <div key={externalId + kind + String(index)} className="grid gap-1 rounded-md border p-3">
            <strong>
              {ota} {otaReference || externalId} · {t('reconcile-' + kind, differenceLabels[kind])}
            </strong>
            <BookingSide names={names} side={pms} label={reservationNumber ?? 'PMS'} />
            <BookingSide names={names} side={channel} label={ota} />
            {kind === 'missing_in_pms' && revisionId && can('pms.channel.manage') && (
              <Button
                variant="outline"
                disabled={busy}
                onClick={() => take.mutate({ connectionId, revisionId })}
              >
                {t('Import booking')}
              </Button>
            )}
          </div>
        ),
      )}
    </section>
  );
};
