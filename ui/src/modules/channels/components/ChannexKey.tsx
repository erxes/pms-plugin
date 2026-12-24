import { IconPlugConnected } from '@tabler/icons-react';
import { buttonVariants, Form, Input, Select, Skeleton } from 'erxes-ui';
import { useFormContext } from 'react-hook-form';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';
import { DateTimeText } from '~/components/Cells.tsx';
import { ErrorText } from '~/components/Page.tsx';
import { Section } from '~/components/Section.tsx';
import { SaveButton } from '~/components/SaveButton.tsx';
import { useAccess } from '~/lib/access.tsx';
import { ENVIRONMENTS } from '@/channels/constants/channelOptions.ts';
import type { KeyValues } from '@/channels/forms/keySchema.ts';
import { useChannelAccount } from '@/channels/hooks/useChannelAccount.ts';
import { useKeyForm } from '@/channels/hooks/useKeyForm.ts';
import type { ChannelAccount } from '@/channels/types/channel.ts';
import { CHANNELS_PAGE } from '@/channels/utils/paths.ts';

const useEnvironmentName = () => {
  const { t } = useTranslation('pms');

  return (environment: string) =>
    environment === 'live'
      ? t('channex-live', 'Live (app.channex.io)')
      : t('channex-sandbox', 'Sandbox (staging.channex.io)');
};

const EnvironmentField = () => {
  const { t } = useTranslation('pms');
  const { control } = useFormContext<KeyValues>();
  const name = useEnvironmentName();

  return (
    <Form.Field
      control={control}
      name="environment"
      render={({ field }) => (
        <Form.Item>
          <Form.Label>{t('Environment')}</Form.Label>
          <Select value={field.value} disabled={field.disabled} onValueChange={field.onChange}>
            <Form.Control>
              <Select.Trigger>
                <Select.Value>{(value: string) => name(value)}</Select.Value>
              </Select.Trigger>
            </Form.Control>
            <Select.Content>
              {ENVIRONMENTS.map((environment) => (
                <Select.Item key={environment} value={environment}>
                  {name(environment)}
                </Select.Item>
              ))}
            </Select.Content>
          </Select>
          <Form.Description>
            {t(
              'channex-environment-hint',
              'Sandbox sells to Channex’s test OTAs. Switch to Live once Channex has certified the connection.',
            )}
          </Form.Description>
          <Form.Message />
        </Form.Item>
      )}
    />
  );
};

const KeyField = ({ saved }: { saved: boolean }) => {
  const { t } = useTranslation('pms');
  const { control } = useFormContext<KeyValues>();

  return (
    <Form.Field
      control={control}
      name="key"
      render={({ field }) => (
        <Form.Item>
          <Form.Label>{t('API key')}</Form.Label>
          <Form.Control>
            <Input
              {...field}
              type="password"
              autoComplete="off"
              spellCheck={false}
              maxLength={2000}
              placeholder={saved ? t('channex-key-replace', 'Paste a new key to replace it') : ''}
            />
          </Form.Control>
          <Form.Description>
            {t(
              'channex-key-hint',
              'In Channex, open your profile › API keys. PMS checks the key with Channex and keeps it in erxes’s vault; nobody sees it again.',
            )}
          </Form.Description>
          <Form.Message />
        </Form.Item>
      )}
    />
  );
};

/** What PMS holds now: which Channex, the key's last four characters and when Channex took it. */
const KeyState = ({ account }: { account: ChannelAccount }) => {
  const { t } = useTranslation('pms');
  const name = useEnvironmentName();

  return (
    <Section
      title={t('channex-key-saved-title', 'Saved key')}
      actions={
        <Link to={CHANNELS_PAGE} className={buttonVariants({ variant: 'secondary', size: 'sm' })}>
          <IconPlugConnected />
          {t('Connect properties')}
        </Link>
      }
    >
      <p className="p-4 text-sm">
        {t('channex-key-state', '{{environment}}, key ending in {{hint}}', {
          environment: name(account.environment),
          hint: account.hint,
        })}
        {account.verifiedAt && (
          <span className="block text-muted-foreground">
            {t('channex-key-checked', 'Channex accepted it')}{' '}
            <DateTimeText value={account.verifiedAt} />
          </span>
        )}
      </p>
    </Section>
  );
};

const KeyForm = ({ account }: { account: ChannelAccount | null }) => {
  const { t } = useTranslation('pms');
  const disabled = !useAccess().can('pms.channel.manage');
  const { form, submit, saving } = useKeyForm(account, disabled);

  return (
    <Form {...form}>
      <form
        className="flex flex-col gap-4"
        noValidate
        aria-label={t('Channex key')}
        onSubmit={(event) => void submit(event)}
      >
        <EnvironmentField />
        <KeyField saved={account !== null} />
        {!disabled && <SaveButton saving={saving} />}
      </form>
    </Form>
  );
};

/**
 * Settings › Integrations › Channex: the organisation's Channex key, which every property's
 * connection sells through. Saving checks it with Channex first.
 */
export const ChannexKey = () => {
  const account = useChannelAccount();

  if (account.error) return <ErrorText error={account.error} />;

  if (account.data === undefined) return <Skeleton className="h-48 w-full" />;

  return (
    <div className="flex flex-col gap-4">
      {account.data && <KeyState account={account.data} />}
      <KeyForm key={account.data?.id ?? 'none'} account={account.data} />
    </div>
  );
};
