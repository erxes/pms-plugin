import { useMutation } from '@tanstack/react-query';
import { Button, Input } from 'erxes-ui';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Money } from '~/components/Cells.tsx';
import { useAccess } from '~/lib/access.tsx';
import type { Outputs } from '~/lib/api.ts';
import { useAfterChange } from '~/lib/mutate.ts';
import { useErrorText } from '~/lib/errors.ts';
import { orpc } from '~/orpc.ts';

type Difference = Outputs['channelBooking']['reconcile']['differences'][number];

const BookingSide = ({ side, label }: { side: Difference['pms']; label: string }) =>
  side && (
    <p>
      {label} · {side.checkIn} – {side.checkOut} ·{' '}
      <Money amount={side.amount} currency={side.currency} /> · {side.roomTypeId}
    </p>
  );

export const Reconciliation = ({ connectionId }: { connectionId: string }) => {
  const { t } = useTranslation('pms');
  const { can } = useAccess();
  const errorText = useErrorText();
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const compare = useMutation(orpc.channelBooking.reconcile.mutationOptions());
  const run = () => compare.mutate({ connectionId, from, to });
  const take = useMutation(orpc.channelBooking.importRevision.mutationOptions(useAfterChange(run)));
  const busy = compare.isPending || take.isPending;

  return (
    <section className="grid gap-3 border-b pb-3 text-sm">
      <h3 className="font-medium">{t('Reconcile OTA bookings')}</h3>
      <p>{t('Arrival dates, up to 31 days')}</p>
      <div className="flex flex-wrap gap-2">
        <Input
          type="date"
          aria-label={t('Arrival from')}
          disabled={busy}
          value={from}
          onChange={(e) => {
            setFrom(e.target.value);
            compare.reset();
          }}
        />
        <Input
          type="date"
          aria-label={t('Arrival through')}
          disabled={busy}
          value={to}
          min={from}
          onChange={(e) => {
            setTo(e.target.value);
            compare.reset();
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
          {t('Bookings checked')} {compare.data.checked} · {t('Differences')}{' '}
          {compare.data.differences.length}
        </p>
      )}
      {compare.data?.differences.map(
        (
          { kind, externalId, otaReference, ota, reservationNumber, pms, channel, revisionId },
          index,
        ) => (
          <div key={externalId + kind + String(index)} className="grid gap-1 rounded-md border p-3">
            <strong>
              {ota} {otaReference || externalId} · {t('reconcile-' + kind)}
            </strong>
            <BookingSide side={pms} label={reservationNumber ?? 'PMS'} />
            <BookingSide side={channel} label={ota} />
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
