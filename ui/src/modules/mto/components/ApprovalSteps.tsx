import { IconBriefcase, IconCash, IconCheck, IconShieldCheck } from '@tabler/icons-react';
import { Badge, Card, cn } from 'erxes-ui';
import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';

const ORDER = ['admin_pending', 'ceo_pending', 'payment_pending'];

export const inApproval = (status: string) => ORDER.includes(status);

type StepState = 'done' | 'current' | 'upcoming';

const STEP_ICONS = [IconShieldCheck, IconBriefcase, IconCash];

const Step = ({
  index,
  state,
  title,
  description,
  badge,
  last,
  children,
}: {
  index: number;
  state: StepState;
  title: string;
  description: string;
  badge: ReactNode;
  last: boolean;
  children?: ReactNode;
}) => {
  const { t } = useTranslation('pms');
  const Icon = STEP_ICONS[index] ?? IconCheck;

  return (
    <li className="relative flex gap-4">
      {!last && (
        <span
          aria-hidden
          className="absolute top-10 bottom-0 left-4 w-px -translate-x-1/2 bg-border"
        />
      )}
      <span
        aria-hidden
        className={cn(
          'z-10 flex size-8 shrink-0 items-center justify-center rounded-full border-2',
          state === 'done' && 'border-success bg-success/10 text-success-text',
          state === 'current' &&
            'border-primary bg-primary text-primary-foreground ring-4 ring-primary/20',
          state === 'upcoming' && 'border-border bg-background text-muted-foreground',
        )}
      >
        {state === 'done' ? (
          <IconCheck className="size-4" stroke={3} />
        ) : (
          <Icon className="size-4" />
        )}
      </span>
      <div
        className={cn(
          'mb-4 flex min-w-0 flex-1 flex-col gap-3 rounded-lg border p-4',
          state === 'current' && 'border-primary',
          state === 'upcoming' && 'border-dashed',
        )}
      >
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div className="flex min-w-0 flex-col gap-1">
            <span className="text-xs text-muted-foreground">
              {t('mto-approval-step', 'Step {{number}}', { number: index + 1 })}
            </span>
            <span className="font-semibold">{title}</span>
            <span className="text-sm text-muted-foreground">{description}</span>
          </div>
          {badge}
        </div>
        {children}
      </div>
    </li>
  );
};

const StepBadge = ({
  state,
  waiting,
  done,
  upcoming,
}: {
  state: StepState;
  waiting: string;
  done: string;
  upcoming: string;
}) => {
  if (state === 'done') return <Badge variant="success">{done}</Badge>;

  if (state === 'current') return <Badge variant="warning">{waiting}</Badge>;

  return <span className="text-xs text-muted-foreground">{upcoming}</span>;
};

export const ApprovalSteps = ({ status, payment }: { status: string; payment: ReactNode }) => {
  const { t } = useTranslation('pms');
  const reached = ORDER.indexOf(status);

  const stateOf = (index: number): StepState => {
    if (index < reached) return 'done';

    return index === reached ? 'current' : 'upcoming';
  };

  const badgeOf = (index: number, waiting: string, done: string, upcoming: string) => (
    <StepBadge state={stateOf(index)} waiting={waiting} done={done} upcoming={upcoming} />
  );

  return (
    <Card>
      <Card.Header>
        <Card.Title>{t('mto-approval', 'Approval')}</Card.Title>
        <Card.Description>
          {t(
            'mto-approval-hint',
            'MTO checks your registration in two steps, then you pay the membership fee.',
          )}
        </Card.Description>
      </Card.Header>
      <Card.Content>
        <ol className="flex flex-col">
          <Step
            index={0}
            state={stateOf(0)}
            title={t('mto-approval-admin', 'Admin')}
            description={t(
              'mto-approval-admin-description',
              'Reviews the registration and sends it to the chief executive',
            )}
            badge={badgeOf(
              0,
              t('mto-approval-waiting', 'Waiting'),
              t('mto-approval-approved', 'Approved'),
              '',
            )}
            last={false}
          />
          <Step
            index={1}
            state={stateOf(1)}
            title={t('mto-approval-ceo', 'Chief executive')}
            description={t(
              'mto-approval-ceo-description',
              'Gives the registration final confirmation',
            )}
            badge={badgeOf(
              1,
              t('mto-approval-waiting', 'Waiting'),
              t('mto-approval-approved', 'Approved'),
              t('mto-approval-ceo-upcoming', 'After admin approval'),
            )}
            last={false}
          />
          <Step
            index={2}
            state={stateOf(2)}
            title={t('mto-approval-payment', 'Payment')}
            description={t(
              'mto-approval-payment-description',
              'Pay the membership fee. The membership starts once MTO receives it.',
            )}
            badge={badgeOf(
              2,
              t('mto-approval-payment-waiting', 'Waiting for payment'),
              t('mto-approval-paid', 'Paid'),
              t('mto-approval-payment-upcoming', 'After both approvals'),
            )}
            last
          >
            {stateOf(2) === 'current' && payment}
          </Step>
        </ol>
      </Card.Content>
    </Card>
  );
};
