import { useMutation } from '@tanstack/react-query';
import { Button, toast, useConfirm, useOpenRecord } from 'erxes-ui';
import { useTranslation } from 'react-i18next';
import { useAccess } from '~/lib/access.tsx';
import { useConfirmLabels } from '~/lib/confirm.ts';
import { useAfterChange } from '~/lib/mutate.ts';
import { useOpenRecordAction } from '~/lib/recordAction.ts';
import { RECORDS } from '~/lib/records.ts';
import { orpc } from '~/orpc.ts';
import type { CheckGroup, CheckKind } from '@/days/utils/auditGroups.ts';

type Item = CheckGroup['items'][number];

/** The record kind behind each record a check lists. */
const KINDS = {
  shift: RECORDS.shift,
  reservation: RECORDS.reservation,
  folio: RECORDS.folio,
  check: RECORDS.check,
};

/** Marks a guest who never came as a no-show, after asking, with the property's no-show fee. */
const NoShowButton = ({ id }: { id: string }) => {
  const { t } = useTranslation('pms');
  const { confirm } = useConfirm();
  const labels = useConfirmLabels();
  const noShow = useMutation(orpc.reservation.noShow.mutationOptions(useAfterChange()));

  const run = () =>
    void confirm({
      message: t(
        'audit-no-show-confirm',
        'Mark the guest as no-show? The property’s no-show fee applies.',
      ),
      options: { ...labels, okLabel: t('audit-no-show', 'No-show') },
    }).then(() => noShow.mutate({ id }));

  return (
    <Button variant="outline" size="sm" disabled={noShow.isPending} onClick={run}>
      {t('audit-no-show', 'No-show')}
    </Button>
  );
};

/** Posts the room charge of the night the row names, at the night's rate. */
const PostButton = ({ id, day }: { id: string; day: string }) => {
  const { t } = useTranslation('pms');
  const post = useMutation(orpc.day.postNight.mutationOptions(useAfterChange()));

  return (
    <Button
      variant="outline"
      size="sm"
      disabled={post.isPending}
      onClick={() => post.mutate({ reservationId: id, day })}
    >
      {t('audit-post', 'Post')}
    </Button>
  );
};

/** A button that opens the row's record on the panel action that fixes it. */
const PanelAction = ({ item, action, label }: { item: Item; action: string; label: string }) => {
  const openAction = useOpenRecordAction(KINDS[item.record]);

  return (
    <Button variant="outline" size="sm" onClick={() => openAction(item.id, action)}>
      {label}
    </Button>
  );
};

/** Opens the row's record, for a fix done there. */
const OpenButton = ({ item }: { item: Item }) => {
  const { t } = useTranslation('pms');
  const { open } = useOpenRecord();

  return (
    <Button
      variant="ghost"
      size="sm"
      onClick={() => open({ contentType: KINDS[item.record].type, contentId: item.id })}
    >
      {t('audit-open', 'Open')}
    </Button>
  );
};

/**
 * The fixes a check's row offers, each done on the row or on its record's panel: a guest due in
 * is marked no-show or checked in, one due out checked out or extended, a missing night posted, a
 * shift closed and a restaurant check voided. The rest open the record.
 */
export const RowActions = ({ kind, item, day }: { kind: CheckKind; item: Item; day: string }) => {
  const { t } = useTranslation('pms');
  const { can } = useAccess();
  const stays = can('pms.stay.manage');

  switch (kind) {
    case 'pending_arrivals':
      return (
        <>
          {can('pms.reservation.cancel') && <NoShowButton id={item.id} />}
          {stays && (
            <PanelAction item={item} action="checkIn" label={t('audit-check-in', 'Check in')} />
          )}
        </>
      );
    case 'pending_departures':
      return stays ? (
        <>
          <PanelAction item={item} action="checkOut" label={t('audit-check-out', 'Check out')} />
          <PanelAction item={item} action="extend" label={t('audit-extend', 'Extend')} />
        </>
      ) : (
        <OpenButton item={item} />
      );
    case 'missing_postings':
      return can('pms.folio.charge') ? (
        <PostButton id={item.id} day={day} />
      ) : (
        <OpenButton item={item} />
      );
    case 'open_shifts':
      return can('pms.shift.work') ? (
        <PanelAction item={item} action="close" label={t('audit-close-shift', 'Close')} />
      ) : (
        <OpenButton item={item} />
      );
    case 'open_checks':
      return (
        <>
          <OpenButton item={item} />
          {can('pms.check.work') && (
            <PanelAction item={item} action="void" label={t('audit-void', 'Void')} />
          )}
        </>
      );
    case 'pending_payments':
    case 'unsettled_folios':
    case 'receipt_errors':
      return <OpenButton item={item} />;
  }
};

/** Marks every guest due in on the day who never came as no-show, after asking, on the server. */
const NoShowAll = ({
  propertyId,
  day,
  count,
}: {
  propertyId: string;
  day: string;
  count: number;
}) => {
  const { t } = useTranslation('pms');
  const { confirm } = useConfirm();
  const labels = useConfirmLabels();

  const noShow = useMutation(
    orpc.reservation.noShowArrivals.mutationOptions(
      useAfterChange(({ marked }) =>
        toast({
          title: t('audit-no-showed', 'Marked {{count}} guests no-show', { count: marked }),
        }),
      ),
    ),
  );

  const run = () =>
    void confirm({
      message: t(
        'audit-no-show-all-confirm',
        'Mark {{count}} guests as no-show? The property’s no-show fee applies to each.',
        { count },
      ),
      options: { ...labels, okLabel: t('audit-no-show-all', 'All no-show') },
    }).then(() => noShow.mutate({ propertyId, day }));

  return (
    <Button variant="outline" size="sm" disabled={noShow.isPending} onClick={run}>
      {t('audit-no-show-all', 'All no-show')}
    </Button>
  );
};

/** Posts the room charge of every night of the day that has none, naming the stays it skipped. */
const PostAll = ({ propertyId, day }: { propertyId: string; day: string }) => {
  const { t } = useTranslation('pms');

  const post = useMutation(
    orpc.day.postNights.mutationOptions(
      useAfterChange(({ posted, skipped }) =>
        toast({
          title: t('audit-posted', 'Posted {{count}} nights', { count: posted }),
          description:
            skipped.length > 0
              ? t('audit-post-skipped', 'No rate for the night, charge by hand: {{numbers}}', {
                  numbers: skipped.map((stay) => stay.number).join(', '),
                })
              : undefined,
        }),
      ),
    ),
  );

  return (
    <Button
      variant="outline"
      size="sm"
      disabled={post.isPending}
      onClick={() => post.mutate({ propertyId, day })}
    >
      {t('audit-post-all', 'Post all')}
    </Button>
  );
};

/** The fix a whole check takes at once, when it has one: arrivals as no-show, nights posted. */
export const GroupAction = ({
  kind,
  propertyId,
  day,
  count,
}: {
  kind: CheckKind;
  propertyId: string;
  day: string;
  /** How many records the check has, loaded or not. */
  count: number;
}) => {
  const { can } = useAccess();

  if (kind === 'pending_arrivals' && can('pms.reservation.cancel') && count > 1) {
    return <NoShowAll propertyId={propertyId} day={day} count={count} />;
  }

  if (kind === 'missing_postings' && can('pms.folio.charge')) {
    return <PostAll propertyId={propertyId} day={day} />;
  }

  return null;
};
