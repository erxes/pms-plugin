import { useMutation, useInfiniteQuery } from '@tanstack/react-query';
import { Button, Input } from 'erxes-ui';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { DateTimeText, Money } from '~/components/Cells.tsx';
import { MemberName } from '~/components/MemberField.tsx';
import { useAccess } from '~/lib/access.tsx';
import type { Outputs } from '~/lib/api.ts';
import { useAfterChange } from '~/lib/mutate.ts';
import { useWorkplace } from '~/lib/property.tsx';
import { useErrorText } from '~/lib/errors.ts';
import { orpc } from '~/orpc.ts';

type RequestRow = Outputs['approval']['get'];

const labels = {
  refund: 'Refund',
  void: 'Void',
  discount: 'Discount',
  rate_override: 'Rate override',
  day_reopen: 'Reopen a closed day',
  pending: 'Pending',
  processing: 'Processing',
  approved: 'Approved',
  rejected: 'Rejected',
} satisfies Record<RequestRow['kind'] | RequestRow['status'], string>;

const Decision = ({ row }: { row: RequestRow }) => {
  const { t } = useTranslation('pms');
  const { userId, can } = useAccess();
  const [reason, setReason] = useState('');
  const approve = useMutation(orpc.approval.approve.mutationOptions(useAfterChange()));
  const reject = useMutation(orpc.approval.reject.mutationOptions(useAfterChange()));
  const busy = approve.isPending || reject.isPending;

  if (
    !can('pms.approval.decide') ||
    !userId ||
    userId === row.requestedBy ||
    (row.status === 'processing' && row.decidedBy !== userId)
  )
    return null;

  return (
    <div className="flex flex-wrap items-center gap-2">
      <Button disabled={busy} onClick={() => approve.mutate({ id: row.id })}>
        {t('Approve and apply')}
      </Button>
      {row.status === 'pending' && (
        <>
          {' '}
          <Input
            className="max-w-xs"
            aria-label={t('Rejection reason')}
            placeholder={t('Rejection reason')}
            value={reason}
            onChange={(e) => setReason(e.target.value)}
          />
          <Button
            variant="outline"
            disabled={busy || !reason.trim()}
            onClick={() => reject.mutate({ id: row.id, reason: reason.trim() })}
          >
            {t('Reject')}
          </Button>
        </>
      )}
    </div>
  );
};

const Requests = ({ propertyId }: { propertyId: string }) => {
  const { t } = useTranslation('pms');
  const errorText = useErrorText();
  const { userId } = useAccess();
  const [pending, setPending] = useState(true);

  const result = useInfiniteQuery(
    orpc.approval.list.infiniteOptions({
      input: (cursor: string | undefined) => ({
        propertyId,
        cursor,
        status: pending ? 'pending' : undefined,
      }),
      initialPageParam: undefined,
      getNextPageParam: (page) => page.nextCursor,
    }),
  );

  const rows = result.data?.pages.flatMap((page) => page.items) ?? [];

  return (
    <main className="flex h-full flex-col gap-4 overflow-auto p-5">
      <h1 className="text-lg font-semibold">{t('Approvals')}</h1>
      <label className="flex items-center gap-2">
        <input type="checkbox" checked={pending} onChange={(e) => setPending(e.target.checked)} />
        {t('Pending requests only')}
      </label>
      {result.error && <p role="alert">{errorText(result.error)}</p>}
      {result.isPending && <p>{t('Loading')}</p>}
      {result.isSuccess && !rows.length && <p>{t('No approval requests')}</p>}
      {rows.map((row) => (
        <article key={row.id} className="grid gap-2 border-b pb-4 text-sm">
          <div className="flex flex-wrap gap-3 font-medium">
            <span>{t('approval-' + row.kind, labels[row.kind])}</span>
            <span>{row.label}</span>
            {row.amount > 0 && <Money amount={row.amount} currency={row.currency} />}
            <span>{t('approval-' + row.status, labels[row.status])}</span>
          </div>
          <div>
            {userId && userId === row.requestedBy ? t('You') : <MemberName id={row.requestedBy} />}{' '}
            · <DateTimeText propertyId={propertyId} value={row.createdAt} />
          </div>
          <p>{row.reason}</p>
          {row.status === 'pending' || row.status === 'processing' ? (
            <Decision row={row} />
          ) : (
            <div>
              {userId && userId === row.decidedBy ? t('You') : <MemberName id={row.decidedBy} />} ·{' '}
              <DateTimeText propertyId={propertyId} value={row.decidedAt} /> {row.decisionReason}
            </div>
          )}
        </article>
      ))}
      {result.hasNextPage && (
        <Button disabled={result.isFetchingNextPage} onClick={() => void result.fetchNextPage()}>
          {t('Load more')}
        </Button>
      )}
    </main>
  );
};

export const ApprovalsPage = () => {
  const { propertyId, error } = useWorkplace();
  const errorText = useErrorText();

  if (error) return <p role="alert">{errorText(error)}</p>;

  return propertyId ? <Requests key={propertyId} propertyId={propertyId} /> : null;
};
