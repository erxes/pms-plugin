import { BalanceRow } from '@/folios/components/BalanceRow.tsx';
import {
  IconAdjustments,
  IconCash,
  IconLink,
  IconLock,
  IconLockOpen,
  IconPlus,
} from '@tabler/icons-react';
import { useMutation } from '@tanstack/react-query';
import { type TRecordSlotProps, useConfirm, useOpenRecord } from 'erxes-ui';
import { useTranslation } from 'react-i18next';
import { DateTimeText, Money, RowButton } from '~/components/Cells.tsx';
import { ActionsMenu, type DetailAction, WithActions } from '~/components/Actions.tsx';
import { RecordNotes } from '~/components/RecordNotes.tsx';
import { MemberName } from '~/components/MemberField.tsx';
import { DetailRow, DetailSection, Loaded, PanelTitle } from '~/components/Panel.tsx';
import { useAccess } from '~/lib/access.tsx';
import type { FolioDetail as Folio } from '~/lib/api.ts';
import { FIELD_ICONS } from '~/lib/fieldIcons.ts';
import { useAfterChange } from '~/lib/mutate.ts';
import { RECORDS } from '~/lib/records.ts';
import { CustomerName } from '@/guests/components/CustomerName.tsx';
import { usePaymentMethods } from '~/lib/settings.ts';
import { AddChargeForm, AdjustForm } from './ChargeForms.tsx';
import { useFolio } from '@/folios/hooks/useFolio.ts';
import { useFolioCashPoint, useFolioVisit } from '@/folios/hooks/useFolioCashPoint.ts';
import { orpc } from '~/orpc.ts';
import { RecordPaymentForm, RequestPaymentForm } from './PaymentForms.tsx';
import { useConfirmLabels } from '~/lib/confirm.ts';

export const FolioTitle = ({ contentId }: TRecordSlotProps) => {
  useFolioVisit(contentId);
  const folio = useFolio(contentId);

  return (
    <PanelTitle loading={folio.isPending} error={folio.error} status={folio.data?.status}>
      {folio.data?.number}
    </PanelTitle>
  );
};

export const FolioActions = ({ contentId }: TRecordSlotProps) => {
  const { t } = useTranslation('pms');
  const { can } = useAccess();
  const { confirm } = useConfirm();
  const confirmLabels = useConfirmLabels();
  const folio = useFolio(contentId);
  const setClosed = useMutation(orpc.folio.setClosed.mutationOptions(useAfterChange()));
  const open = folio.data?.status === 'open';

  if (!folio.data || !can('pms.folio.close')) return null;

  return (
    <ActionsMenu
      label={t('Folio actions')}
      actions={[
        {
          label: t('Close folio'),
          icon: IconLock,
          hidden: !open || setClosed.isPending,
          onClick: () =>
            void confirm({
              message: t('close-folio', 'Close folio {{number}}? It takes no new charges.', {
                number: folio.data?.number ?? '',
              }),
              options: confirmLabels,
            }).then(() => setClosed.mutate({ id: contentId, closed: true })),
        },
        {
          label: t('Reopen folio'),
          icon: IconLockOpen,
          hidden: open || setClosed.isPending,
          onClick: () => setClosed.mutate({ id: contentId, closed: false }),
        },
      ]}
    />
  );
};

const Facts = ({ folio }: { folio: Folio }) => {
  const { t } = useTranslation('pms');
  const { open } = useOpenRecord();
  const { reservationId } = folio;

  return (
    <DetailSection title={t('Folio')}>
      <DetailRow label={t('Reservation')} icon={FIELD_ICONS.reservation}>
        {reservationId === null ? (
          folio.groupId ? (
            t('Master folio')
          ) : (
            t('walk-in-folio', 'None: a walk-in guest’s bill')
          )
        ) : (
          <RowButton
            onClick={() =>
              open({ contentType: RECORDS.reservation.type, contentId: reservationId })
            }
          >
            {folio.reservationNumber ?? ''}
          </RowButton>
        )}
      </DetailRow>
      {folio.groupName && (
        <DetailRow label={t('Group')} icon={FIELD_ICONS.guests}>
          {folio.groupName}
        </DetailRow>
      )}
      <DetailRow label={t('Customer')} icon={FIELD_ICONS.customer}>
        <CustomerName id={folio.customerId} name={folio.customerName} />
      </DetailRow>
      <DetailRow label={t('Currency')} icon={FIELD_ICONS.currency}>
        {folio.currency}
      </DetailRow>
      {folio.closedAt && (
        <DetailRow label={t('Closed')} icon={FIELD_ICONS.date}>
          {folio.closedAt && <DateTimeText propertyId={folio.propertyId} value={folio.closedAt} />}
        </DetailRow>
      )}
      {folio.closedBy && (
        <DetailRow label={t('Closed by')} icon={FIELD_ICONS.member}>
          <MemberName id={folio.closedBy} />
        </DetailRow>
      )}
    </DetailSection>
  );
};

const Totals = ({ folio }: { folio: Folio }) => {
  const { t } = useTranslation('pms');
  const { totals, currency } = folio;

  return (
    <DetailSection title={t('Totals')}>
      <DetailRow label={t('Charges')} icon={FIELD_ICONS.amount}>
        <Money amount={totals.charges} currency={currency} />
      </DetailRow>
      <DetailRow label={t('Paid')} icon={FIELD_ICONS.amount}>
        <Money amount={totals.paid} currency={currency} />
      </DetailRow>
      <DetailRow label={t('Refunded')} icon={FIELD_ICONS.amount}>
        <Money amount={totals.refunded} currency={currency} />
      </DetailRow>
      <BalanceRow balance={totals.balance} currency={currency} />
    </DetailSection>
  );
};

const useDetailActions = (folio: Folio): DetailAction[] => {
  const { t } = useTranslation('pms');
  const { can } = useAccess();
  const editable = folio.status === 'open';
  const takePayments = editable && can('pms.payment.manage');
  const methods = usePaymentMethods(folio.propertyId);
  const cashAt = useFolioCashPoint(folio.id);

  return [
    {
      key: 'charge',
      label: t('Add charge'),
      icon: IconPlus,
      hidden: !editable || !can('pms.folio.charge'),
      form: (done) => <AddChargeForm folio={folio} done={done} />,
    },
    {
      key: 'record',
      label: t('Record payment'),
      icon: IconCash,
      hidden: !takePayments || !methods.recorded.length,
      form: (done) => <RecordPaymentForm folio={folio} cashAt={cashAt} done={done} />,
    },
    {
      key: 'adjust',
      label: t('Adjust or discount'),
      icon: IconAdjustments,
      hidden: !editable || !can('pms.folio.adjust'),
      form: (done) => <AdjustForm folio={folio} done={done} />,
    },
    {
      key: 'request',
      label: t('Request online payment'),
      icon: IconLink,
      hidden: !takePayments || !methods.online,
      form: (done) => <RequestPaymentForm folio={folio} done={done} />,
    },
  ];
};

const FolioBody = ({ folio }: { folio: Folio }) => (
  <WithActions
    actions={useDetailActions(folio)}
    top={<RecordNotes subject={{ type: 'folio', id: folio.id }} propertyId={folio.propertyId} />}
  >
    <Facts folio={folio} />
    <Totals folio={folio} />
  </WithActions>
);

export const FolioDetail = ({ contentId }: TRecordSlotProps) => (
  <Loaded query={useFolio(contentId)}>
    {(folio) => <FolioBody key={folio.id} folio={folio} />}
  </Loaded>
);
