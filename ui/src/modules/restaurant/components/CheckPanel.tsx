import {
  IconArrowsSplit,
  IconBed,
  IconCash,
  IconChefHat,
  IconDiscount,
  IconPencil,
  IconPrinter,
  IconToolsKitchen2,
  IconX,
} from '@tabler/icons-react';
import { useMutation } from '@tanstack/react-query';
import type { TRecordSlotProps } from 'erxes-ui';
import { toast, useConfirm, useOpenRecord } from 'erxes-ui';
import { useTranslation } from 'react-i18next';
import { useNavigate } from 'react-router-dom';
import { type DetailAction, WithActions } from '~/components/Actions.tsx';
import { RecordNotes } from '~/components/RecordNotes.tsx';
import { DateTimeText, GuestName, RowButton } from '~/components/Cells.tsx';
import { MemberName } from '~/components/MemberField.tsx';
import { DetailRow, DetailSection, Loaded, PanelTitle } from '~/components/Panel.tsx';
import { useAccess } from '~/lib/access.tsx';
import { useConfirmLabels } from '~/lib/confirm.ts';
import { useRequestedAction } from '~/lib/recordAction.ts';
import { FIELD_ICONS } from '~/lib/fieldIcons.ts';
import { useAfterChange } from '~/lib/mutate.ts';
import { RECORDS } from '~/lib/records.ts';
import { orpc } from '~/orpc.ts';
import { useCheck, useRefreshChangedPrice } from '@/restaurant/hooks/useRestaurant.ts';
import type { CheckRecord } from '@/restaurant/types.ts';
import { isUnpaid } from '@/restaurant/utils/pay.ts';
import { posPath } from '@/restaurant/utils/posPath.ts';
import { usePrintCheck } from '@/restaurant/hooks/usePrintCheck.ts';
import { ChargeToRoomForm, CheckEditForm, VoidCheckForm } from './CheckForms.tsx';
import { DiscountForm, SplitForm } from './CheckSettleForms.tsx';
import { CheckLines, CheckMenu, NoOrdering } from './CheckLines.tsx';

export { CheckNew } from './CheckForms.tsx';

export const CheckTitle = ({ contentId }: TRecordSlotProps) => {
  const { t } = useTranslation('pms');
  const check = useCheck(contentId);
  const table = check.data?.tableName;

  return (
    <PanelTitle loading={check.isPending} error={check.error} status={check.data?.status}>
      {check.data &&
        (table
          ? t('{{number}} · table {{table}}', { number: check.data.number, table })
          : check.data.number)}
    </PanelTitle>
  );
};

/** Sends what is new to the kitchen, and says so. */
export const useSendToKitchen = () => {
  const { t } = useTranslation('pms');

  return useMutation(
    orpc.check.send.mutationOptions(
      useAfterChange(({ sent }) => {
        toast({ title: t('{{count}} sent to the kitchen', { count: sent.length }) });
      }),
    ),
  );
};

/** A check's forms and prints: discount, split, table, the kitchen ticket, the bill, void. */
const useCheckForms = (
  check: CheckRecord,
  onSplit: ((checkId: string) => void) | undefined,
): DetailAction[] => {
  const { t } = useTranslation('pms');
  const { can } = useAccess();
  const printCheck = usePrintCheck();
  const work = check.status === 'open' && can('pms.check.work');

  return [
    {
      key: 'discount',
      label: t('Discount'),
      icon: IconDiscount,
      hidden: !work || !can('pms.check.discount'),
      form: (done) => <DiscountForm check={check} done={done} />,
    },
    {
      key: 'split',
      label: t('Split the check'),
      icon: IconArrowsSplit,
      hidden: !work || !check.lines.length,
      form: (done) => <SplitForm check={check} done={done} onSplit={onSplit} />,
    },
    {
      key: 'edit',
      label: t('Table and covers'),
      icon: IconPencil,
      hidden: !work,
      form: (done) => <CheckEditForm check={check} done={done} />,
    },
    {
      key: 'ticket',
      label: t('Print the kitchen ticket'),
      icon: IconToolsKitchen2,
      hidden: !check.lines.some((line) => line.status === 'sent'),
      run: () =>
        printCheck.kitchen(
          check,
          check.lines.filter((line) => line.status === 'sent'),
        ),
    },
    {
      key: 'print',
      label: t('Print the bill'),
      icon: IconPrinter,
      hidden: !check.lines.length,
      run: () => printCheck.bill(check),
    },
    {
      key: 'void',
      destructive: true,
      label: t('Void check'),
      icon: IconX,
      hidden: !work,
      form: (done) => <VoidCheckForm check={check} done={done} />,
    },
  ];
};

/**
 * What a member may do with a check: on its panel and at the point of sale, which takes the
 * payment itself instead of billing (`bill: false`).
 */
export const useCheckActions = (
  check: CheckRecord,
  { bill: billing = true, onSplit }: { bill?: boolean; onSplit?: (checkId: string) => void } = {},
): DetailAction[] => {
  const { t } = useTranslation('pms');
  const { can, readOnly } = useAccess();
  const navigate = useNavigate();
  const { open } = useOpenRecord();
  const { confirm } = useConfirm();
  const confirmLabels = useConfirmLabels();
  const send = useSendToKitchen();

  const bill = useMutation(
    orpc.check.bill.mutationOptions({
      ...useRefreshChangedPrice(),
      ...useAfterChange((billed) => {
        if (billed.folioId && can('pms.folio.view'))
          open({ contentType: RECORDS.folio.type, contentId: billed.folioId });
      }),
    }),
  );

  const work = check.status === 'open' && can('pms.check.work');

  return [
    {
      key: 'send',
      label: t('Send to the kitchen'),
      icon: IconChefHat,
      hidden: !work || !check.unsent || !billing,
      run: () => send.mutate({ id: check.id }),
    },
    {
      key: 'charge',
      label: t('Charge to room'),
      icon: IconBed,
      hidden: !work,
      form: (done) => <ChargeToRoomForm check={check} done={done} />,
    },
    {
      key: 'bill',
      label: t('Bill and take payment'),
      icon: IconCash,
      hidden: !work || !billing,
      run: () =>
        void confirm({
          message: t(
            'bill-check',
            'Close check {{number}} on a folio of its own and take the payment there?',
            { number: check.number },
          ),
          options: confirmLabels,
        }).then(() => bill.mutate({ id: check.id, expectedDue: check.due })),
    },
    {
      key: 'pay',
      label: t('Take the payment'),
      icon: IconCash,
      hidden: !isUnpaid(check) || !billing || readOnly || !can('pms.check.pay'),
      run: () => void navigate(posPath(check)),
    },
    ...useCheckForms(check, onSplit),
  ];
};

const Facts = ({ check }: { check: CheckRecord }) => {
  const { t } = useTranslation('pms');
  const { can } = useAccess();
  const { open } = useOpenRecord();
  const { reservationId, folioId } = check;
  const room = [check.roomNumber, check.reservationNumber].filter(Boolean).join(' · ');

  return (
    <DetailSection title={t('Check')}>
      <DetailRow label={t('Outlet')} icon={FIELD_ICONS.property}>
        {check.outletName}
      </DetailRow>
      {check.tableName && (
        <DetailRow label={t('Table')} icon={FIELD_ICONS.name}>
          {check.tableName}
        </DetailRow>
      )}
      {check.covers !== null && (
        <DetailRow label={t('Covers')} icon={FIELD_ICONS.guests}>
          {check.covers.toString()}
        </DetailRow>
      )}
      <DetailRow label={t('Opened')} icon={FIELD_ICONS.date}>
        <DateTimeText value={check.createdAt} timezone={check.timezone} />
      </DetailRow>
      <DetailRow label={t('Opened by')} icon={FIELD_ICONS.member}>
        <MemberName id={check.createdBy} />
      </DetailRow>
      {reservationId && (
        <DetailRow label={t('Room')} icon={FIELD_ICONS.room}>
          {can('pms.reservation.view') ? (
            <RowButton
              onClick={() =>
                open({ contentType: RECORDS.reservation.type, contentId: reservationId })
              }
            >
              {room}
            </RowButton>
          ) : (
            room
          )}
          <GuestName name={check.guestName} />
        </DetailRow>
      )}
      {folioId && (
        <DetailRow label={t('Folio')} icon={FIELD_ICONS.folio}>
          {can('pms.folio.view') ? (
            <RowButton
              onClick={() => open({ contentType: RECORDS.folio.type, contentId: folioId })}
            >
              {check.folioNumber ?? ''}
            </RowButton>
          ) : (
            check.folioNumber
          )}
        </DetailRow>
      )}
      {check.closedAt && (
        <DetailRow label={t('Closed')} icon={FIELD_ICONS.date}>
          <DateTimeText value={check.closedAt} timezone={check.timezone} />
        </DetailRow>
      )}
      {check.voidReason && (
        <DetailRow label={t('Reason')} icon={FIELD_ICONS.note}>
          {check.voidReason}
        </DetailRow>
      )}
    </DetailSection>
  );
};

const CheckDetailOf = ({ check }: { check: CheckRecord }) => {
  const { can } = useAccess();
  const editable = check.status === 'open' && can('pms.check.work');
  const requested = useRequestedAction(check.id);

  return (
    <WithActions
      actions={useCheckActions(check)}
      openAction={requested.action}
      onActionClosed={requested.clear}
      top={<RecordNotes subject={{ type: 'check', id: check.id }} propertyId={check.propertyId} />}
    >
      <Facts check={check} />
      <CheckLines check={check} editable={editable} />
      {editable && <CheckMenu check={check} />}
      {check.status === 'open' && !editable && <NoOrdering open />}
    </WithActions>
  );
};

export const CheckDetail = ({ contentId }: TRecordSlotProps) => (
  <Loaded query={useCheck(contentId)}>{(check) => <CheckDetailOf check={check} />}</Loaded>
);
