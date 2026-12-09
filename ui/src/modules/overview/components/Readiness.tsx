import { IconAlertTriangle, IconCircleCheck, IconListCheck } from '@tabler/icons-react';
import { useQuery } from '@tanstack/react-query';
import { Skeleton } from 'erxes-ui';
import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';
import { DayText } from '~/components/Cells.tsx';
import { Group } from '~/components/Figures.tsx';
import { ErrorText } from '~/components/Page.tsx';
import { type Need, useAccess } from '~/lib/access.tsx';
import type { Outputs } from '~/lib/api.ts';
import { propertySearch } from '~/lib/property.tsx';
import { RECORDS } from '~/lib/records.ts';
import { orpc } from '~/orpc.ts';

type RoomType = Outputs['report']['readiness']['roomTypes'][number];

type Payments = Outputs['property']['payments'];

/** One thing to check: whether it is done, what it says, and the page that fixes it. */
const Step = ({
  done,
  children,
  to,
  label,
  need,
}: {
  done: boolean;
  children: ReactNode;
  to?: string;
  label?: string;
  need?: Need;
}) => {
  const { t } = useTranslation('pms');
  const { can } = useAccess();
  const Mark = done ? IconCircleCheck : IconAlertTriangle;

  return (
    <li className="flex flex-wrap items-center gap-x-2 gap-y-1 px-4 py-2 text-sm">
      <Mark
        aria-hidden
        className={done ? 'size-4 shrink-0 text-success-text' : 'size-4 shrink-0 text-warning-text'}
      />
      <span className="min-w-0 flex-1 wrap-break-word">{children}</span>
      {!done &&
        to &&
        label &&
        (need === undefined || can(need) ? (
          <Link
            to={to}
            className="shrink-0 text-xs font-medium text-primary-text underline-offset-2 hover:underline"
          >
            {label}
          </Link>
        ) : (
          <span className="shrink-0 text-xs text-muted-foreground">
            {t('setup-ask-manager', 'A manager sets this up in Settings.')}
          </span>
        ))}
    </li>
  );
};

const PriceText = ({ type }: { type: RoomType }) => {
  const { t } = useTranslation('pms');

  if (type.price === 'later') {
    return (
      <>
        {t('readiness-price-later', 'Priced from')} <DayText value={type.from} />
      </>
    );
  }

  return {
    ready: t('readiness-price-ready', 'Priced for tonight'),
    inactive: t('readiness-price-inactive', 'Its price is in a rate plan that is not active'),
    missing: t('readiness-price-missing', 'No price'),
  }[type.price];
};

const RoomTypeSteps = ({ type, propertyId }: { type: RoomType; propertyId: string }) => {
  const { t } = useTranslation('pms');
  const search = propertySearch(propertyId);

  const planTo = type.ratePlanId
    ? `${RECORDS.ratePlan.path(type.ratePlanId)}${search}`
    : `/pms/settings/rates${search}`;

  return (
    <>
      <Step
        done={type.rooms > 0}
        to={`/pms/settings/rooms${search}`}
        label={t('readiness-add-rooms', 'Add rooms')}
        need="pms.room.manage"
      >
        <span className="font-medium">{type.name}</span> ·{' '}
        {type.rooms > 0
          ? t('readiness-rooms', { defaultValue: '{{count}} rooms to sell', count: type.rooms })
          : t('readiness-no-rooms', 'No rooms to sell')}
      </Step>
      <Step
        done={type.price === 'ready'}
        to={planTo}
        label={
          type.price === 'inactive'
            ? t('readiness-activate-plan', 'Activate the plan')
            : t('readiness-set-price', 'Set a price')
        }
        need={type.price === 'inactive' ? 'pms.rate.publish' : 'pms.rate.manage'}
      >
        <span className="font-medium">{type.name}</span> · <PriceText type={type} />
      </Step>
    </>
  );
};

/** Whether the property's receipts are issued: its eBarimt config, or the default, is on. */
const issuesReceipts = (payments: Payments) => {
  const config = payments.ebarimtId
    ? payments.ebarimtConfigs.find((one) => one.id === payments.ebarimtId)
    : payments.ebarimtConfigs.find((one) => one.isDefault);

  return config?.status === 'active';
};

const PaymentSteps = ({ propertyId, currency }: { propertyId: string; currency: string }) => {
  const { t } = useTranslation('pms');
  const payments = useQuery(orpc.property.payments.queryOptions({ input: { propertyId } }));
  const to = `/pms/settings/payments${propertySearch(propertyId)}`;

  if (!payments.data) return null;

  return (
    <>
      <Step
        done={payments.data.gateways.length > 0}
        to={to}
        label={t('readiness-connect-payments', 'Connect an account')}
        need="pms.settings.manage"
      >
        {payments.data.gateways.length > 0
          ? t('readiness-payments', 'Guests can pay online')
          : t('readiness-no-payments', 'No account to take payments online')}
      </Step>
      {currency === 'MNT' && (
        <Step
          done={issuesReceipts(payments.data)}
          to={to}
          label={t('readiness-pick-ebarimt', 'Pick an eBarimt config')}
          need="pms.settings.manage"
        >
          {issuesReceipts(payments.data)
            ? t('readiness-ebarimt', 'Payments get an eBarimt receipt')
            : t('readiness-no-ebarimt', 'Payments get no eBarimt receipt')}
        </Step>
      )}
    </>
  );
};

/**
 * What the property lacks before its first booking: each active room type's rooms and tonight's
 * price, then online payments and eBarimt. `always` shows it when nothing is missing too.
 */
export const Readiness = ({
  propertyId,
  currency,
  always = false,
}: {
  propertyId: string;
  currency: string;
  always?: boolean;
}) => {
  const { t } = useTranslation('pms');
  const readiness = useQuery(orpc.report.readiness.queryOptions({ input: { propertyId } }));
  const search = propertySearch(propertyId);

  if (readiness.error) return <ErrorText error={readiness.error} />;

  if (!readiness.data) return always ? <Skeleton className="h-40" /> : null;

  const { roomTypes } = readiness.data;
  const gaps = roomTypes.filter((type) => type.rooms === 0 || type.price !== 'ready');

  if (!always && roomTypes.length > 0 && !gaps.length) return null;

  return (
    <Group
      icon={IconListCheck}
      title={
        readiness.data.ready
          ? t('readiness-title-gaps', 'Not every room type can be booked')
          : t('readiness-title', 'Before your first booking')
      }
    >
      <ul className="divide-y">
        {roomTypes.length === 0 && (
          <Step
            done={false}
            to={`/pms/settings/room-types${search}`}
            label={t('readiness-add-room-type', 'Add a room type')}
            need="pms.property.manage"
          >
            {t('readiness-no-room-types', 'No room types')}
          </Step>
        )}
        {(always ? roomTypes : gaps).map((type) => (
          <RoomTypeSteps key={type.id} type={type} propertyId={propertyId} />
        ))}
        {!readiness.data.ready && <PaymentSteps propertyId={propertyId} currency={currency} />}
      </ul>
    </Group>
  );
};
