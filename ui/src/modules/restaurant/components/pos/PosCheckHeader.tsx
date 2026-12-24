import { IconMinus, IconPlus, IconUsers } from '@tabler/icons-react';
import { Button, useOpenRecord } from 'erxes-ui';
import { useTranslation } from 'react-i18next';
import { StatusBadge } from '~/components/StatusBadge.tsx';
import { RECORDS } from '~/lib/records.ts';
import type { CheckEdits } from '@/restaurant/hooks/useCheckLines.ts';
import type { CheckRecord } from '@/restaurant/types.ts';
import { OrderTypeToggle } from './OrderTypeToggle.tsx';

/** As many guests as the API takes at one check. */
const COVERS_MAX = 500;

/** How many sit at the check, counted up and down where the waiter sees it. */
const Covers = ({ covers, edits }: { covers: number | null; edits: CheckEdits | null }) => {
  const { t } = useTranslation('pms');

  if (!edits) {
    return covers ? (
      <span className="flex items-center gap-1 text-sm text-muted-foreground tabular-nums">
        <IconUsers className="size-3.5" aria-label={t('Covers')} />
        {covers}
      </span>
    ) : null;
  }

  return (
    <fieldset className="flex items-center gap-0.5">
      <legend className="sr-only">{t('Covers')}</legend>
      <IconUsers className="size-4 text-muted-foreground" aria-hidden />
      <Button
        type="button"
        size="icon"
        variant="ghost"
        className="size-7"
        aria-label={t('One guest fewer')}
        disabled={!covers || covers <= 1}
        onClick={() => edits.setCovers((covers ?? 1) - 1)}
      >
        <IconMinus />
      </Button>
      <output className="min-w-5 text-center text-sm font-semibold tabular-nums">
        {covers ?? '–'}
      </output>
      <Button
        type="button"
        size="icon"
        variant="ghost"
        className="size-7"
        aria-label={t('One more guest')}
        disabled={(covers ?? 0) >= COVERS_MAX}
        onClick={() => edits.setCovers((covers ?? 0) + 1)}
      >
        <IconPlus />
      </Button>
    </fieldset>
  );
};

/**
 * The check's place, guests and how it is served, changed in place while it is open, with its
 * number to open the record and a button for the next check.
 */
export const PosCheckHeader = ({
  check,
  edits,
  onNew,
}: {
  check: CheckRecord;
  /** Null when the check is closed or the member may only look. */
  edits: CheckEdits | null;
  onNew: () => void;
}) => {
  const { t } = useTranslation('pms');
  const { open } = useOpenRecord();

  const place = check.tableName
    ? t('Table {{table}}', { table: check.tableName })
    : check.roomReservationId
      ? t('Room {{number}}', { number: check.roomNumber ?? '' })
      : '';

  return (
    <header className="flex flex-col gap-2 border-b px-3 py-2.5">
      <div className="flex flex-wrap items-center gap-2">
        {place && <h2 className="text-base font-semibold">{place}</h2>}
        {check.roomReservationId && check.guestName && (
          <span className="text-sm text-muted-foreground">{check.guestName}</span>
        )}
        {check.status !== 'open' && <StatusBadge status={check.status} />}
        <button
          type="button"
          className={
            place
              ? 'ms-auto text-sm text-muted-foreground hover:underline'
              : 'text-base font-semibold hover:underline'
          }
          onClick={() => open({ contentType: RECORDS.check.type, contentId: check.id })}
        >
          {check.number}
        </button>
        <Button
          variant="ghost"
          size="icon"
          className={place ? undefined : 'ms-auto'}
          aria-label={t('pos-new-check', 'New check')}
          title={t('pos-new-check', 'New check')}
          onClick={onNew}
        >
          <IconPlus />
        </Button>
      </div>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <Covers covers={check.covers} edits={edits} />
        {edits ? (
          <OrderTypeToggle orderType={check.orderType} onChange={edits.setOrderType} />
        ) : (
          check.orderType === 'room_service' && (
            <span className="text-sm text-muted-foreground">{t('Room service')}</span>
          )
        )}
      </div>
    </header>
  );
};
