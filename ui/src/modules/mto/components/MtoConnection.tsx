import { IconAlertTriangle } from '@tabler/icons-react';
import { Badge, Button, Form, Input, Skeleton, useConfirm } from 'erxes-ui';
import type { ReactNode } from 'react';
import { useFormContext } from 'react-hook-form';
import { useTranslation } from 'react-i18next';
import { DateTimeText, NOT_AVAILABLE } from '~/components/Cells.tsx';
import { ErrorText } from '~/components/Page.tsx';
import { Section } from '~/components/Section.tsx';
import { useAccess } from '~/lib/access.tsx';
import { useConfirmLabels } from '~/lib/confirm.ts';
import type { CodeValues } from '@/mto/forms/codeSchema.ts';
import { useCodeForm, useMtoActions, useMtoLink } from '@/mto/hooks/useMto.ts';
import type { MtoLink } from '@/mto/types/mto.ts';

const CodeField = ({ replacing }: { replacing: boolean }) => {
  const { t } = useTranslation('pms');
  const { control } = useFormContext<CodeValues>();

  return (
    <Form.Field
      control={control}
      name="code"
      render={({ field }) => (
        <Form.Item>
          <Form.Label>
            {replacing
              ? t('mto-new-code', 'New connection code')
              : t('mto-code', 'Connection code')}
          </Form.Label>
          <Form.Control>
            <Input {...field} type="password" autoComplete="off" spellCheck={false} />
          </Form.Control>
          <Form.Description>
            {replacing
              ? t(
                  'mto-new-code-hint',
                  'Paste it when MTO makes a new code: the old one stops working.',
                )
              : t(
                  'mto-code-hint',
                  'MTO’s staff make the code for your company. PMS keeps it in erxes’s vault and sends MTO how many tourists you served each month, by country.',
                )}
          </Form.Description>
          <Form.Message />
        </Form.Item>
      )}
    />
  );
};

const CodeForm = ({ replacing }: { replacing: boolean }) => {
  const { t } = useTranslation('pms');
  const { form, submit, saving } = useCodeForm();

  return (
    <Form {...form}>
      <form
        className="flex flex-col gap-4"
        noValidate
        aria-label={t('mto-code', 'Connection code')}
        onSubmit={(event) => void submit(event)}
      >
        <CodeField replacing={replacing} />
        <Button type="submit" size="sm" className="self-end" disabled={saving}>
          {t('Connect')}
        </Button>
      </form>
    </Form>
  );
};

const Fact = ({ label, children }: { label: string; children: ReactNode }) => (
  <div className="flex items-center justify-between gap-4 text-sm">
    <span className="text-muted-foreground">{label}</span>
    <span className="text-right">{children}</span>
  </div>
);

const StatusBadge = ({ link }: { link: MtoLink }) => {
  const { t } = useTranslation('pms');

  if (link.lastError) {
    return <Badge variant="warning">{t('mto-attention', 'Needs attention')}</Badge>;
  }

  if (link.status === 'connected') {
    return <Badge variant="success">{t('mto-status-connected', 'Connected')}</Badge>;
  }

  return <Badge variant="warning">{t('mto-status-disconnected', 'Not connected')}</Badge>;
};

const Actions = () => {
  const { t } = useTranslation('pms');
  const { confirm } = useConfirm();
  const labels = useConfirmLabels();
  const { sync, remove, busy } = useMtoActions();

  return (
    <div className="flex flex-wrap justify-end gap-2">
      <Button variant="outline" size="sm" disabled={busy} onClick={() => sync.mutate({})}>
        {t('mto-sync', 'Sync now')}
      </Button>
      <Button
        variant="destructive"
        size="sm"
        disabled={busy}
        onClick={() => {
          void confirm({
            message: t(
              'mto-remove-confirm',
              'Stop sending MTO your tourist counts and delete the code? MTO keeps what it has.',
            ),
            options: labels,
          }).then(() => remove.mutate({}));
        }}
      >
        {t('Remove')}
      </Button>
    </div>
  );
};

/** What PMS holds: whom MTO knows the hotel as, where the link stands and the last push. */
const LinkState = ({ link, manages }: { link: MtoLink; manages: boolean }) => {
  const { t } = useTranslation('pms');

  return (
    <Section title={t('Connection')} actions={manages && <Actions />}>
      <div className="flex flex-col gap-3 p-4">
        <Fact label={t('mto-member', 'Member')}>{link.memberName || NOT_AVAILABLE}</Fact>
        <Fact label={t('Status')}>
          <StatusBadge link={link} />
        </Fact>
        <Fact label={t('mto-last-sent', 'Last sent')}>
          {link.lastPushedAt ? (
            <DateTimeText value={link.lastPushedAt} />
          ) : (
            t('mto-never', 'Not yet')
          )}
        </Fact>
        {link.lastError && (
          <p role="alert" className="flex gap-2 text-xs text-warning-text">
            <IconAlertTriangle className="size-4 flex-none" />
            {link.lastError}
          </p>
        )}
      </div>
    </Section>
  );
};

/**
 * Settings › Integrations › MTO: the connection code MTO made for the hotel. Once saved, PMS
 * sends MTO every hour how many tourists checked in each month, by nationality.
 */
/**
 * The connection is the workspace's, shared by every property, so only a member who works in
 * every property connects, syncs or removes it; others see its state.
 */
export const MtoConnection = () => {
  const link = useMtoLink();
  const { allProperties } = useAccess();

  if (link.error) return <ErrorText error={link.error} />;

  if (link.data === undefined) return <Skeleton className="h-48 w-full" />;

  return (
    <div className="flex flex-col gap-4">
      {link.data && <LinkState link={link.data} manages={allProperties} />}
      {allProperties && <CodeForm key={link.data?.id ?? 'none'} replacing={link.data !== null} />}
    </div>
  );
};
