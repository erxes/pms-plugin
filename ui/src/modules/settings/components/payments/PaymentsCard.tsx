import { IconExternalLink } from '@tabler/icons-react';
import { useQuery } from '@tanstack/react-query';
import { Skeleton } from 'erxes-ui';
import { type ReactNode, useId } from 'react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';
import { ErrorText } from '~/components/Page.tsx';
import { useAccess } from '~/lib/access.tsx';
import { useProperty } from '~/lib/property.tsx';
import { orpc } from '~/orpc.ts';
import { Section } from '@/settings/components/form/Section.tsx';
import { useSavePayments } from '@/settings/hooks/payments/useSavePayments.ts';
import { movedGateway, toggledGateway } from '@/settings/utils/gatewayOrder.ts';
import { EbarimtPicker } from './EbarimtPicker.tsx';
import { GatewayPicker } from './GatewayPicker.tsx';

/** Core's pages for payment accounts and eBarimt configs. */
const INTEGRATIONS_PATH = '/settings/integrations';
const EBARIMT_PATH = '/settings/integrations/ebarimt';

const PaymentsSection = ({ children }: { children: ReactNode }) => {
  const { t } = useTranslation('pms');

  return (
    <Section
      id="payments"
      title={t('Payments')}
      description={t(
        'payments-card-hint',
        'How customers pay here and which eBarimt config issues the receipts.',
      )}
    >
      {children}
    </Section>
  );
};

const ManageLink = ({ to, children }: { to: string; children: ReactNode }) => (
  <Link
    to={to}
    className="inline-flex items-center gap-1 self-start text-xs text-primary-text underline-offset-4 hover:underline"
  >
    {children}
    <IconExternalLink className="size-3.5" aria-hidden />
  </Link>
);

const Muted = ({ children }: { children: ReactNode }) => (
  <p className="text-sm text-muted-foreground">{children}</p>
);

const PropertyPayments = ({ propertyId }: { propertyId: string }) => {
  const { t } = useTranslation('pms');
  const { can } = useAccess();
  const payments = useQuery(orpc.property.payments.queryOptions({ input: { propertyId } }));
  const save = useSavePayments(propertyId);
  const disabled = !can('pms.settings.manage');
  const heading = useId();

  if (!payments.data) {
    return payments.error ? (
      <ErrorText error={payments.error} />
    ) : (
      <Skeleton className="h-40 w-full" />
    );
  }

  const { gateways, gatewayIds, ebarimtConfigs, ebarimtId } = payments.data;

  return (
    <>
      <div className="flex flex-col gap-2">
        <span id={heading} className="text-sm font-medium">
          {t('Payment accounts')}
        </span>
        {gateways.length ? (
          <>
            <GatewayPicker
              gateways={gateways}
              labelledBy={heading}
              picked={gatewayIds}
              disabled={disabled}
              onToggle={(id, on) =>
                save((now) => ({ gatewayIds: toggledGateway(now.gatewayIds, id, on) }))
              }
              onMove={(id, by) =>
                save((now) => ({ gatewayIds: movedGateway(now.gatewayIds, id, by) }))
              }
            />
            {!gatewayIds.length && (
              <p className="text-xs text-muted-foreground">
                {t('gateways-none-picked', 'None picked: the organisation’s default gateway.')}
              </p>
            )}
          </>
        ) : (
          <Muted>
            {t(
              'no-payment-accounts',
              'No payment accounts yet. Connect one in Settings › Integrations.',
            )}
          </Muted>
        )}
        <ManageLink to={INTEGRATIONS_PATH}>
          {t('manage-integrations', 'Manage in Settings › Integrations')}
        </ManageLink>
      </div>
      <div className="flex flex-col gap-2">
        {ebarimtConfigs.length ? (
          <EbarimtPicker
            configs={ebarimtConfigs}
            picked={ebarimtId}
            disabled={disabled}
            onChange={(id) => save(() => ({ ebarimtId: id }))}
          />
        ) : (
          <Muted>
            {t('no-ebarimt-configs', 'No eBarimt config yet. Add one in Settings › eBarimt.')}
          </Muted>
        )}
        <ManageLink to={EBARIMT_PATH}>
          {t('manage-ebarimt', 'Manage in Settings › eBarimt')}
        </ManageLink>
      </div>
    </>
  );
};

/**
 * Settings › Payments for the sidebar's property: the payment accounts it offers, in order, and
 * the eBarimt config that issues its receipts. Each change saves at once.
 */
export const PaymentsCard = () => {
  const { t } = useTranslation('pms');
  const { property, error, loading } = useProperty();

  return (
    <PaymentsSection>
      {property ? (
        <PropertyPayments key={property.id} propertyId={property.id} />
      ) : error ? (
        <ErrorText error={error} />
      ) : loading ? (
        <Skeleton className="h-40 w-full" />
      ) : (
        <Muted>{t('payments-no-property', 'Add a property to choose how its guests pay.')}</Muted>
      )}
    </PaymentsSection>
  );
};
