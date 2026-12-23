import { Section } from '~/components/Section.tsx';
import { Button, Select, useFormat } from 'erxes-ui';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';
import { Money } from '~/components/Cells.tsx';
import type { DayRange } from '~/components/DateRows.tsx';
import { type ActiveProperty, ErrorText } from '~/components/Page.tsx';
import { AccessGuard, useAccess } from '~/lib/access.tsx';
import type { Outputs } from '~/lib/api.ts';
import { useBankReconciliation } from '@/reports/hooks/useBankReconciliation.ts';
import { reportAmount } from '@/reports/utils/reportAmount.ts';
import { ReportDownload } from './ReportDownload.tsx';

type Result = Outputs['payment']['reconcileBankTransfers'];

const Exceptions = ({ result, currency }: { result: Result; currency: string }) => {
  const { t } = useTranslation('pms');
  const format = useFormat();

  const labels: Record<Result['exceptions'][number]['reason'], string> = {
    unknown_reference: t('bank-credit-unknown', 'No reservation matches the reference'),
    ambiguous_reference: t('bank-credit-ambiguous', 'More than one match needs review'),
    invalid_date: t('bank-credit-date', 'Check the transaction date'),
    closed_booking: t('bank-credit-closed', 'The reservation or folio is closed'),
    amount_mismatch: t('bank-credit-amount', 'The amount does not match'),
    pending_invoice: t('bank-credit-invoice', 'There is an online payment in progress'),
  };

  return (
    <>
      <output className="text-sm">
        {t('bank-reconciliation-result', {
          defaultValue: '{{recorded}} recorded · {{known}} already recorded · {{review}} to review',
          recorded: format.number(result.recorded),
          known: format.number(result.known),
          review: format.number(result.exceptions.length),
        })}
      </output>
      {result.exceptions.length > 0 && (
        <>
          <div className="flex justify-end">
            <ReportDownload
              name="bank-reconciliation-exceptions"
              rows={() => [
                [
                  t('Reference'),
                  t('Date'),
                  t('Description'),
                  t('Reason'),
                  t('Amount'),
                  t('Expected amount'),
                  t('Currency'),
                ],
                ...result.exceptions.map((line) => [
                  line.reservationNumber ?? line.id,
                  line.date,
                  line.description,
                  labels[line.reason],
                  reportAmount(line.amount, currency),
                  reportAmount(line.expected, currency),
                  currency,
                ]),
              ]}
            />
          </div>
          <ul className="divide-y rounded-lg border">
            {result.exceptions.map((line) => (
              <li
                key={line.id}
                className="flex flex-wrap items-start justify-between gap-2 p-3 text-sm"
              >
                <div className="min-w-0 flex-1 basis-48 space-y-1">
                  <p className="font-medium">{labels[line.reason]}</p>
                  <p className="wrap-anywhere text-muted-foreground">
                    {[line.reservationNumber, line.date, line.description || line.id]
                      .filter(Boolean)
                      .join(' · ')}
                  </p>
                </div>
                <div className="text-right">
                  <Money amount={line.amount} currency={currency} />
                  {line.expected !== null && (
                    <p className="text-xs text-muted-foreground">
                      {t('Expected amount')} <Money amount={line.expected} currency={currency} />
                    </p>
                  )}
                </div>
              </li>
            ))}
          </ul>
        </>
      )}
    </>
  );
};

const BankReconciliation = ({ property, range }: { property: ActiveProperty; range: DayRange }) => {
  const { t } = useTranslation('pms');
  const { readOnly } = useAccess();

  const { active, configured, connections, selected, setConnectionId, reconciliation } =
    useBankReconciliation(property, range);

  return (
    <Section
      title={t('Bank reconciliation')}
      description={t(
        'bank-reconciliation-hint',
        'Read the bank statement and record credits whose reference and amount match a reservation. Review the other credits here.',
      )}
    >
      <div className="flex flex-col gap-4 p-4">
        {!configured && (
          <p className="text-sm">
            {t(
              'bank-reconciliation-account',
              'Choose a supported bank account and turn on bank transfers in payment settings.',
            )}{' '}
            <Link
              to={`/pms/settings/payments?property=${property.id}`}
              className="text-primary underline"
            >
              {t('Payments')}
            </Link>
          </p>
        )}
        {connections.data && active.length === 0 && (
          <p className="text-sm">
            {t(
              'bank-reconciliation-connection',
              'Connect this bank in Integrations to read its statement.',
            )}{' '}
            <Link to="/settings/integrations" className="text-primary underline">
              {t('Integrations')}
            </Link>
          </p>
        )}
        {selected && (
          <div className="flex flex-wrap items-center gap-2">
            {active.length > 1 && (
              <Select value={selected.id} onValueChange={(id) => setConnectionId(id ?? '')}>
                <Select.Trigger aria-label={t('Bank')}>
                  <Select.Value>{selected.name}</Select.Value>
                </Select.Trigger>
                <Select.Content>
                  {active.map((connection) => (
                    <Select.Item key={connection.id} value={connection.id}>
                      {connection.name}
                    </Select.Item>
                  ))}
                </Select.Content>
              </Select>
            )}
            <span className="text-sm tabular-nums">{property.bankAccountNumber}</span>
            <Button
              size="sm"
              disabled={readOnly || reconciliation.isPending}
              onClick={() => reconciliation.mutate(selected.id)}
            >
              {reconciliation.isPending ? t('Loading…') : t('Reconcile and record')}
            </Button>
          </div>
        )}
        <ErrorText error={connections.error ?? reconciliation.error} />
        {reconciliation.data && (
          <Exceptions result={reconciliation.data} currency={property.currency} />
        )}
      </div>
    </Section>
  );
};

export const BankReport = ({ property, range }: { property: ActiveProperty; range: DayRange }) => {
  const { t } = useTranslation('pms');

  return (
    <AccessGuard
      action={['pms.folio.view', 'pms.payment.manage']}
      page={t('Bank reconciliation')}
      wayOut={{ to: '/pms/reports', name: t('Reports') }}
    >
      <BankReconciliation
        key={JSON.stringify([property.id, property.bankCode, property.bankAccountNumber, range])}
        property={property}
        range={range}
      />
    </AccessGuard>
  );
};
