import { IconBed } from '@tabler/icons-react';
import { useMutation, useQuery } from '@tanstack/react-query';
import { Badge, Button, Skeleton, useOpenRecord } from 'erxes-ui';
import { useTranslation } from 'react-i18next';
import { Money, NOT_AVAILABLE } from '~/components/Cells.tsx';
import { Group } from '~/components/Figures.tsx';
import { ErrorText } from '~/components/Page.tsx';
import { useAccess } from '~/lib/access.tsx';
import { useAfterChange } from '~/lib/mutate.ts';
import { RECORDS } from '~/lib/records.ts';
import type { Outputs } from '~/lib/api.ts';
import { orpc } from '~/orpc.ts';
import type { Audit } from '@/days/types.ts';

type Night = Outputs['day']['nights'][number];

const STATUS_BADGES = {
  posted: 'secondary',
  differs: 'warning',
  missing: 'destructive',
  overstay: 'warning',
} as const;

const useStatusText = () => {
  const { t } = useTranslation('pms');

  return (status: Night['status']) =>
    ({
      posted: t('Posted'),
      differs: t('night-differs', 'Not the rate'),
      missing: t('night-missing', 'Not posted'),
      overstay: t('Overstay'),
    })[status];
};

/** One occupied room: its guest, the charge posted for the night against its rate, and the fix. */
const NightRow = ({
  night,
  day,
  currency,
  canPost,
}: {
  night: Night;
  day: string;
  currency: string;
  canPost: boolean;
}) => {
  const { t } = useTranslation('pms');
  const { open } = useOpenRecord();
  const statusText = useStatusText();
  const post = useMutation(orpc.day.postNight.mutationOptions(useAfterChange()));

  return (
    <li className="flex flex-wrap items-center gap-x-3 gap-y-1 px-4 py-2 text-sm">
      <span className="w-20 font-medium tabular-nums">
        {night.room ? t('Room {{number}}', { number: night.room }) : NOT_AVAILABLE}
      </span>
      <span className="min-w-0 flex-1">
        {night.guest ?? t('No guest yet')}
        <span className="text-muted-foreground"> · {night.number}</span>
      </span>
      <span className="flex flex-col items-end tabular-nums">
        {night.posted === null ? (
          NOT_AVAILABLE
        ) : (
          <Money amount={night.posted} currency={currency} />
        )}
        {night.rate !== null && (
          <span className="text-xs text-muted-foreground">
            {t('Nightly rate')}: <Money amount={night.rate} currency={currency} />
          </span>
        )}
      </span>
      <Badge variant={STATUS_BADGES[night.status]}>{statusText(night.status)}</Badge>
      <div className="ml-auto flex gap-2">
        <Button
          variant="secondary"
          size="sm"
          onClick={() =>
            open({ contentType: RECORDS.reservation.type, contentId: night.reservationId })
          }
        >
          {t('Open reservation')}
        </Button>
        {canPost && night.status === 'missing' && (
          <Button
            variant="outline"
            size="sm"
            disabled={post.isPending}
            onClick={() => post.mutate({ reservationId: night.reservationId, day })}
          >
            {t('night-post', 'Post the charge')}
          </Button>
        )}
      </div>
    </li>
  );
};

/**
 * The room charges of the audited night: each occupied room with the charge posted for it and
 * its rate, the missing and the differing marked. A missing night is posted here once. A night
 * stayed past check-out is marked an overstay: it has no rate to post until the stay is extended.
 */
export const AuditNights = ({ propertyId, audit }: { propertyId: string; audit: Audit }) => {
  const { t } = useTranslation('pms');
  const { can } = useAccess();
  const nights = useQuery(orpc.day.nights.queryOptions({ input: { propertyId, day: audit.day } }));
  const rows = nights.data ?? [];
  const canPost = !audit.locked && can('pms.folio.charge');

  const wrong = rows.filter(
    (night) => night.status === 'missing' || night.status === 'differs',
  ).length;

  const overstayed = audit.checks.some(
    (check) => check.kind === 'pending_departures' && check.count > 0,
  );

  return (
    <Group title={t('audit-nights', 'Room charges')} count={wrong || undefined} icon={IconBed}>
      <ErrorText error={nights.error} />
      {nights.isPending && <Skeleton className="m-4 h-16" />}
      {nights.data && rows.length === 0 && (
        <p className="p-4 text-sm text-muted-foreground">
          {overstayed
            ? t(
                'audit-no-nights-overstayed',
                'No booked night to charge. Guests past their departure have no rate for this night: check them out or extend the stay above.',
              )
            : t('audit-no-nights', 'No room was occupied this night.')}
        </p>
      )}
      {rows.length > 0 && (
        <ul className="divide-y">
          {rows.map((night) => (
            <NightRow
              key={night.reservationId}
              night={night}
              day={audit.day}
              currency={audit.currency}
              canPost={canPost}
            />
          ))}
        </ul>
      )}
    </Group>
  );
};
