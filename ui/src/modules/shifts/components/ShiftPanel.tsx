import { IconArrowsExchange, IconLock } from '@tabler/icons-react';
import { useQuery } from '@tanstack/react-query';
import type { TRecordSlotProps } from 'erxes-ui';
import { useTranslation } from 'react-i18next';
import { WithActions } from '~/components/Actions.tsx';
import type { DetailAction } from '~/components/Actions.tsx';
import { DateTimeText, Money } from '~/components/Cells.tsx';
import { MemberName } from '~/components/MemberField.tsx';
import { DetailRow, DetailSection, Loaded, PanelTitle } from '~/components/Panel.tsx';
import { RecordRows } from '~/components/RecordRows.tsx';
import { useAccess } from '~/lib/access.tsx';
import { FIELD_ICONS } from '~/lib/fieldIcons.ts';
import { useLabel } from '~/lib/format.ts';
import { usePropertyCurrency } from '~/lib/property.tsx';
import { orpc } from '~/orpc.ts';
import { CashForm } from '@/shifts/components/CashPanel.tsx';
import { CloseShiftForm, Difference, ShiftTotals } from '@/shifts/components/CloseShiftPanel.tsx';
import { useRequestedShiftAction } from '@/shifts/hooks/useShiftAction.ts';
import type { Movement, ShiftDetail as ShiftRecord } from '@/shifts/types.ts';

const useShift = (id: string) => useQuery(orpc.shift.get.queryOptions({ input: { id } }));

const statusOf = (shift: ShiftRecord) => {
  if (shift.closedAt) return 'closed';

  return shift.overdue ? 'overdue' : 'open';
};

export const ShiftTitle = ({ contentId }: TRecordSlotProps) => {
  const shift = useShift(contentId);

  return (
    <PanelTitle
      loading={shift.isPending}
      error={shift.error}
      status={shift.data && statusOf(shift.data)}
    >
      {shift.data?.drawerName}
    </PanelTitle>
  );
};

/** What happened to the drawer's money during the shift, newest last. */
const Movements = ({ movements, currency }: { movements: Movement[]; currency: string }) => {
  const { t } = useTranslation('pms');
  const name = useLabel();

  return (
    <DetailSection title={t('Movements')}>
      <RecordRows
        loading={false}
        error={null}
        empty={movements.length === 0 && t('No money moved in this shift')}
      >
        {movements.map((movement) => (
          <li
            key={`${movement.createdAt.toString()}-${movement.kind}-${movement.amount}`}
            className="flex items-center gap-3 px-3 py-2 text-sm"
          >
            <span className="min-w-0 flex-1">
              <span className="block truncate">
                {name(movement.kind)} · {name(movement.method)}
              </span>
              {movement.note && (
                <span className="block truncate text-muted-foreground">{movement.note}</span>
              )}
            </span>
            <span className="text-muted-foreground">
              <DateTimeText value={movement.createdAt} />
            </span>
            <Money amount={movement.amount} currency={currency} />
          </li>
        ))}
      </RecordRows>
    </DetailSection>
  );
};

/** The opening and closing counts, each with its difference and the reason given for it. */
const Counts = ({ shift, currency }: { shift: ShiftRecord; currency: string }) => {
  const { t } = useTranslation('pms');

  return (
    <>
      <DetailRow label={t('Opening count')} icon={FIELD_ICONS.amount}>
        <Money amount={shift.openingCounted} currency={currency} />
      </DetailRow>
      <DetailRow label={t('Opening difference')} icon={FIELD_ICONS.amount}>
        <Difference amount={shift.openingCounted - shift.openingExpected} currency={currency} />
        {shift.openingReason && ` · ${shift.openingReason}`}
      </DetailRow>
      {shift.closingCounted !== null && (
        <>
          <DetailRow label={t('Closing count')} icon={FIELD_ICONS.amount}>
            <Money amount={shift.closingCounted} currency={currency} />
          </DetailRow>
          <DetailRow label={t('Closing difference')} icon={FIELD_ICONS.amount}>
            <Difference
              amount={shift.closingCounted - (shift.closingExpected ?? 0)}
              currency={currency}
            />
            {shift.closingReason && ` · ${shift.closingReason}`}
          </DetailRow>
          <DetailRow label={t('Left in drawer')} icon={FIELD_ICONS.amount}>
            <Money amount={shift.leftInDrawer} currency={currency} />
          </DetailRow>
        </>
      )}
    </>
  );
};

const ShiftFacts = ({ shift, currency }: { shift: ShiftRecord; currency: string }) => {
  const { t } = useTranslation('pms');

  return (
    <>
      <DetailSection title={t('Shift')}>
        <DetailRow label={t('Holder')} icon={FIELD_ICONS.member}>
          <MemberName id={shift.holderId} />
        </DetailRow>
        {shift.periodName && (
          <DetailRow label={t('Shift time')} icon={FIELD_ICONS.time}>
            {shift.periodName}
          </DetailRow>
        )}
        <DetailRow label={t('Opened')} icon={FIELD_ICONS.date}>
          <DateTimeText value={shift.openedAt} propertyId={shift.propertyId} />
        </DetailRow>
        {shift.closedAt && (
          <DetailRow label={t('Closed')} icon={FIELD_ICONS.date}>
            <DateTimeText value={shift.closedAt} propertyId={shift.propertyId} />
          </DetailRow>
        )}
        {shift.closedBy && shift.closedBy !== shift.holderId && (
          <DetailRow label={t('Closed by')} icon={FIELD_ICONS.member}>
            <MemberName id={shift.closedBy} />
          </DetailRow>
        )}
      </DetailSection>
      <DetailSection title={t('Cash')}>
        {shift.closedAt ? (
          <Counts shift={shift} currency={currency} />
        ) : (
          <ShiftTotals shift={shift} currency={currency} />
        )}
      </DetailSection>
      <Movements movements={shift.movements} currency={currency} />
    </>
  );
};

const useDetailActions = (shift: ShiftRecord, currency: string): DetailAction[] => {
  const { t } = useTranslation('pms');
  const { can, userId } = useAccess();
  const mine = shift.holderId === userId;
  const open = shift.closedAt === null;

  return [
    {
      key: 'close',
      label: t('Close shift'),
      icon: IconLock,
      hidden: !open || !(mine || can('pms.shift.manage')),
      form: (done) => (
        <CloseShiftForm shift={shift} currency={currency} othersShift={!mine} done={done} />
      ),
    },
    {
      key: 'cash',
      label: t('Cash in/out'),
      icon: IconArrowsExchange,
      hidden: !open || !mine,
      form: (done) => <CashForm shift={shift} currency={currency} done={done} />,
    },
  ];
};

const ShiftDetailOf = ({ shift, currency }: { shift: ShiftRecord; currency: string }) => {
  const requested = useRequestedShiftAction(shift.id);

  return (
    <WithActions
      actions={useDetailActions(shift, currency)}
      openAction={requested.action ?? undefined}
      onActionClosed={requested.clear}
    >
      <ShiftFacts shift={shift} currency={currency} />
    </WithActions>
  );
};

const WithCurrency = ({ shift }: { shift: ShiftRecord }) => {
  const currency = usePropertyCurrency(shift.propertyId);

  return currency ? <ShiftDetailOf shift={shift} currency={currency} /> : null;
};

export const ShiftDetail = ({ contentId }: TRecordSlotProps) => (
  <Loaded query={useShift(contentId)}>{(shift) => <WithCurrency shift={shift} />}</Loaded>
);
