import { ACCOUNT_BANKS, mongolianBank } from '@erxes/core-contract/mongolianBanks';
import { Button, Form, Input, Select, Skeleton, Switch } from 'erxes-ui';
import { useFormContext, useFormState } from 'react-hook-form';
import { useTranslation } from 'react-i18next';
import { NoProperty } from '~/components/NoProperty.tsx';
import { ErrorText } from '~/components/Page.tsx';
import { useAccess } from '~/lib/access.tsx';
import type { Outputs } from '~/lib/api.ts';
import { useProperty } from '~/lib/property.tsx';
import { usePaymentMethods } from '~/lib/settings.ts';
import { Section } from '@/settings/components/form/Section.tsx';
import type { BankTransferValues } from '@/settings/forms/bankTransferSchema.ts';
import { useBankTransferForm } from '@/settings/hooks/payments/useBankTransferForm.ts';

type Property = Outputs['property']['list']['items'][number];

/** A bank's name in the member's language. */
const useBankName = () => {
  const { i18n } = useTranslation('pms');

  return (code: string) => {
    const bank = mongolianBank(code);

    if (!bank) return code;

    return i18n.language === 'mn' ? bank.nameMn : bank.name;
  };
};

const BankField = () => {
  const { t } = useTranslation('pms');
  const { control } = useFormContext<BankTransferValues>();
  const bankName = useBankName();

  return (
    <Form.Field
      control={control}
      name="bankCode"
      render={({ field }) => (
        <Form.Item>
          <Form.Label>{t('Bank')}</Form.Label>
          <Select value={field.value} disabled={field.disabled} onValueChange={field.onChange}>
            <Form.Control>
              <Select.Trigger>
                <Select.Value>
                  {(value: string) => (value ? bankName(value) : t('Pick a bank'))}
                </Select.Value>
              </Select.Trigger>
            </Form.Control>
            <Select.Content>
              {ACCOUNT_BANKS.map((bank) => (
                <Select.Item key={bank.code} value={bank.code}>
                  {bankName(bank.code)}
                </Select.Item>
              ))}
            </Select.Content>
          </Select>
          <Form.Message />
        </Form.Item>
      )}
    />
  );
};

const AccountRow = ({
  name,
  label,
  numeric,
}: {
  name: 'accountNumber' | 'recipient';
  label: string;
  numeric?: boolean;
}) => {
  const { control } = useFormContext<BankTransferValues>();

  return (
    <Form.Field
      control={control}
      name={name}
      render={({ field }) => (
        <Form.Item>
          <Form.Label>{label}</Form.Label>
          <Form.Control>
            <Input
              {...field}
              inputMode={numeric ? 'numeric' : undefined}
              autoComplete="off"
              maxLength={numeric ? 30 : 200}
            />
          </Form.Control>
          <Form.Message />
        </Form.Item>
      )}
    />
  );
};

const OfferField = () => {
  const { t } = useTranslation('pms');
  const { control } = useFormContext<BankTransferValues>();
  const { recorded } = usePaymentMethods();

  return (
    <Form.Field
      control={control}
      name="on"
      render={({ field }) => (
        <Form.Item>
          <div className="flex items-center justify-between gap-4">
            <div className="flex min-w-0 flex-col gap-1">
              <Form.Label>{t('Offer')}</Form.Label>
              <Form.Description>
                {recorded.includes('bank_transfer')
                  ? t(
                      'bank-transfer-offer-hint',
                      'Guests booking on the website can pick it once the account is filled in.',
                    )
                  : t(
                      'bank-transfer-method-off',
                      'Bank transfer is off under Payment methods: guests aren’t offered it until it is on.',
                    )}
              </Form.Description>
            </div>
            <Form.Control>
              <Switch
                checked={field.value}
                disabled={field.disabled}
                onCheckedChange={field.onChange}
              />
            </Form.Control>
          </div>
        </Form.Item>
      )}
    />
  );
};

/** Save, enabled once something changed: `useFormState` subscribes, as the compiled form can't. */
const SaveButton = ({ saving }: { saving: boolean }) => {
  const { t } = useTranslation('pms');
  const { isDirty } = useFormState<BankTransferValues>();

  return (
    <Button type="submit" size="sm" className="self-end" disabled={saving || !isDirty}>
      {t('Save')}
    </Button>
  );
};

const BankTransferForm = ({ property }: { property: Property }) => {
  const { t } = useTranslation('pms');
  const { can } = useAccess();
  const disabled = !can('pms.settings.manage');
  const { form, submit, saving } = useBankTransferForm(property, disabled);

  return (
    <Form {...form}>
      <form
        className="flex flex-col gap-4"
        noValidate
        aria-label={t('Bank transfer')}
        onSubmit={(event) => void submit(event)}
      >
        <OfferField />
        <div className="grid gap-4 md:grid-cols-2">
          <BankField />
          <AccountRow name="accountNumber" label={t('Account number')} numeric />
        </div>
        <AccountRow name="recipient" label={t('Recipient')} />
        {!disabled && <SaveButton saving={saving} />}
      </form>
    </Form>
  );
};

/**
 * Settings › Payments › Bank transfer for the sidebar's property: the account its website's
 * guests may transfer to. Staff record each transfer on the folio when the money arrives.
 */
export const BankTransferCard = () => {
  const { t } = useTranslation('pms');
  const { property, error, loading } = useProperty();

  return (
    <Section
      id="payments"
      title={t('Bank transfer')}
      description={t(
        'bank-transfer-hint',
        'Customers transfer to this account; staff confirm the payment once the money arrives.',
      )}
    >
      {property ? (
        <BankTransferForm key={property.id} property={property} />
      ) : error ? (
        <ErrorText error={error} />
      ) : loading ? (
        <Skeleton className="h-40 w-full" />
      ) : (
        <NoProperty
          hint={t('bank-transfer-no-property-hint', 'Each property has its own transfer account.')}
        />
      )}
    </Section>
  );
};
