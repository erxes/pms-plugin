import { IconExternalLink, IconPencil, IconRefresh } from '@tabler/icons-react';
import { Button, buttonVariants, Card, cn, CopyText, useFormat } from 'erxes-ui';
import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import type { MtoRegistration } from '@/mto/hooks/useMto.ts';
import { ApprovalSteps, inApproval } from './ApprovalSteps.tsx';

type Review = NonNullable<MtoRegistration['review']>;

type Status = Review['status'];

const DOTS: Partial<Record<Status, string>> = {
  active: 'bg-success',
  expired: 'bg-warning',
  materials_ended: 'bg-muted-foreground',
  admin_pending: 'bg-destructive',
  ceo_pending: 'bg-destructive',
  payment_pending: 'bg-destructive',
  suspended: 'bg-foreground',
};

const useStatusText = () => {
  const { t } = useTranslation('pms');

  const status: Record<Status, string> = {
    admin_pending: t('mto-review-admin_pending', 'MTO’s registration officer is checking it'),
    ceo_pending: t('mto-review-ceo_pending', 'Waiting for the executive director’s approval'),
    payment_pending: t('mto-review-payment_pending', 'Waiting for the membership fee'),
    active: t('mto-review-active', 'Valid'),
    expired: t('mto-review-expired', 'Expired'),
    materials_ended: t('mto-review-materials_ended', 'Documents missing'),
    suspended: t('mto-review-suspended', 'Suspended'),
    rejected: t('mto-review-rejected', 'Sent back'),
  };

  const payment: Record<Review['paymentStatus'], string> = {
    unpaid: t('mto-payment-unpaid', 'Not paid'),
    paid: t('mto-payment-paid', 'Paid'),
    manual_verified: t('mto-payment-manual_verified', 'Payment confirmed'),
  };

  const note: Partial<Record<Status, string>> = {
    materials_ended: t(
      'mto-note-materials_ended',
      'Some of the documents you sent are missing. Send them to MTO’s office.',
    ),
    suspended: t(
      'mto-note-suspended',
      'Your membership is suspended. Ask MTO’s office for the details.',
    ),
  };

  return { status, payment, note };
};

const Tugrik = ({ amount }: { amount: number }) => {
  const format = useFormat();

  return <span className="tabular-nums">{`${format.number(amount)}₮`}</span>;
};

const Fact = ({ label, children }: { label: string; children: ReactNode }) => (
  <div>
    <dt className="text-muted-foreground">{label}</dt>
    <dd>{children}</dd>
  </div>
);

const Detail = ({ label, children }: { label: string; children: ReactNode }) => (
  <div className="flex items-center justify-between gap-4 px-4 py-3">
    <dt className="text-muted-foreground">{label}</dt>
    <dd className="text-right font-semibold">{children}</dd>
  </div>
);

const BankTransfer = ({
  bank,
  amount,
  renewing,
}: {
  bank: MtoRegistration['bank'];
  amount: number;
  renewing: boolean;
}) => {
  const { t } = useTranslation('pms');

  return (
    <div className="grid gap-3 border-t pt-4">
      <h4 className="font-semibold">
        {renewing ? t('mto-renew', 'Renew the membership') : t('mto-transfer', 'Pay by transfer')}
      </h4>
      {amount > 0 && (
        <div className="flex items-center justify-between gap-4 rounded-lg bg-muted p-4">
          <span className="text-sm text-muted-foreground">
            {renewing
              ? t('mto-annual-fee', 'Annual membership fee')
              : t('mto-membership-fee', 'Membership fee')}
          </span>
          <span className="text-xl font-bold">
            <Tugrik amount={amount} />
          </span>
        </div>
      )}
      <dl className="divide-y rounded-lg border text-sm">
        <Detail label={t('mto-bank', 'Bank')}>{bank.bank}</Detail>
        <Detail label={t('mto-account-number', 'Account number')}>
          <CopyText value={bank.accountNumber}>{bank.accountNumber}</CopyText>
        </Detail>
        {bank.iban && (
          <Detail label="IBAN">
            <CopyText value={bank.iban}>{bank.iban}</CopyText>
          </Detail>
        )}
        <Detail label={t('mto-account-name', 'Account name')}>{bank.accountName}</Detail>
        <Detail label={t('mto-transfer-description', 'Transfer description')}>
          Байгууллагын нэр + Регистрийн дугаар
        </Detail>
      </dl>
      <p className="rounded-lg bg-warning/15 p-4 text-sm text-warning-text">
        {t('mto-company-account', 'Pay from a bank account in the company’s name.')}
      </p>
      <p className="rounded-lg bg-info/10 p-4 text-sm text-info-text">
        {renewing
          ? t('mto-renew-checked', 'The membership renews once MTO’s staff confirm the transfer.')
          : t(
              'mto-transfer-checked',
              'The payment status changes once MTO’s staff confirm the transfer.',
            )}
      </p>
    </div>
  );
};

const OnlinePayment = ({ payment }: { payment: NonNullable<Review['payment']> }) => {
  const { t } = useTranslation('pms');

  return (
    <div className="flex flex-wrap items-center gap-4 border-t pt-4">
      {payment.qrImage && (
        <img
          src={payment.qrImage}
          alt={t('mto-payment-qr', 'QR code to pay')}
          className="size-36 rounded border bg-background p-1"
        />
      )}
      {payment.paymentUrl && (
        <a href={payment.paymentUrl} target="_blank" rel="noreferrer" className={buttonVariants()}>
          <IconExternalLink />
          {payment.kind === 'renewal'
            ? t('mto-pay-renewal', 'Pay the renewal fee')
            : t('mto-pay-joining', 'Pay the membership fee')}
        </a>
      )}
    </div>
  );
};

const StatusLine = ({ review }: { review: Review | null }) => {
  const { t } = useTranslation('pms');
  const text = useStatusText();

  if (!review) {
    return (
      <p className="text-sm text-muted-foreground">
        {t('mto-registration-draft', 'Not sent to MTO yet: fill in the form below and send it.')}
      </p>
    );
  }

  const note = text.note[review.status];

  return (
    <div className="grid gap-1" aria-live="polite">
      <p className="flex items-baseline gap-2 font-semibold">
        {DOTS[review.status] && (
          <span aria-hidden className={cn('size-2.5 shrink-0 rounded-full', DOTS[review.status])} />
        )}
        {text.status[review.status]}
      </p>
      <p className="text-sm text-muted-foreground">{text.payment[review.paymentStatus]}</p>
      {note && <p className="pt-2 text-sm text-muted-foreground">{note}</p>}
    </div>
  );
};

const StatusHeader = ({
  refreshing,
  onRefresh,
}: {
  refreshing: boolean;
  onRefresh: () => void;
}) => {
  const { t } = useTranslation('pms');

  return (
    <div className="flex flex-wrap items-center justify-between gap-3">
      <h3 className="text-lg font-bold">{t('mto-registration-status', 'Registration status')}</h3>
      <Button variant="ghost" size="sm" disabled={refreshing} onClick={onRefresh}>
        <IconRefresh />
        {t('mto-refresh-status', 'Refresh status')}
      </Button>
    </div>
  );
};

const Payment = ({
  review,
  bank,
  amount,
  owing,
  renewing,
}: {
  review: Review | null;
  bank: MtoRegistration['bank'];
  amount: number;
  owing: boolean;
  renewing: boolean;
}) => (
  <>
    {review?.payment && <OnlinePayment payment={review.payment} />}
    {(owing || renewing) && <BankTransfer bank={bank} amount={amount} renewing={renewing} />}
  </>
);

export const RegistrationStatus = ({
  page,
  refreshing,
  onRefresh,
  onFix,
}: {
  page: MtoRegistration;
  refreshing: boolean;
  onRefresh: () => void;
  onFix?: () => void;
}) => {
  const { t } = useTranslation('pms');
  const format = useFormat();
  const { registration, review, fee, bank } = page;
  const owing = review?.status === 'payment_pending';
  const renewing = review?.status === 'expired' && fee !== null && !fee.oneTime;
  const joining = review?.joiningFee ?? fee?.joining ?? 0;
  const approving = review !== null && inApproval(review.status);

  const payment = (
    <Payment
      review={review}
      bank={bank}
      amount={renewing ? (fee?.annual ?? 0) : joining}
      owing={owing}
      renewing={renewing}
    />
  );

  return (
    <div className="grid gap-4">
      <Card>
        <Card.Content>
          <div className="grid gap-4">
            <StatusHeader refreshing={refreshing} onRefresh={onRefresh} />
            <StatusLine review={review} />
            {review?.rejectionReason && (
              <p className="text-sm whitespace-pre-wrap text-destructive-text">
                {review.rejectionReason}
              </p>
            )}
            {review?.status === 'rejected' && onFix && (
              <Button className="justify-self-start" onClick={onFix}>
                <IconPencil />
                {t('mto-fix-resend', 'Fix and send again')}
              </Button>
            )}
            <dl className="grid gap-3 text-sm sm:grid-cols-2">
              {review && (
                <Fact label={t('mto-submitted-on', 'Sent on')}>
                  {format.date(registration.createdAt)}
                </Fact>
              )}
              {review?.membershipValidUntil && (
                <Fact label={t('mto-valid-until', 'Membership valid until')}>
                  {format.date(review.membershipValidUntil)}
                </Fact>
              )}
              {(!review || !owing) && joining > 0 && (
                <Fact label={t('mto-membership-fee', 'Membership fee')}>
                  <Tugrik amount={joining} />
                </Fact>
              )}
              {review?.renewalFee !== null && review?.renewalFee !== undefined && (
                <Fact label={t('mto-renewal-fee', 'Renewal fee')}>
                  <Tugrik amount={review.renewalFee} />
                </Fact>
              )}
            </dl>
            {!approving && payment}
          </div>
        </Card.Content>
      </Card>
      {review && approving && <ApprovalSteps status={review.status} payment={payment} />}
    </div>
  );
};
