import { Trans, useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';
import { Section } from '@/settings/components/form/Section.tsx';
import { Copyable, InfoRow } from '@/settings/components/website/InfoRow.tsx';

/** Core's list of portal keys, where the website's key is made. */
const PORTAL_KEYS_PATH = '/settings/api-keys?tab=portal';

/** Where a customer signs in: core's address, which is the browser's. */
const signInAddress = () => `${window.location.origin}/core/v1/portal/auth`;

/** What a developer needs to call the website API: its address, how to get a token, the sign-in. */
export const AddressCard = ({ address }: { address: string }) => {
  const { t } = useTranslation('pms');

  return (
    <Section
      id="website"
      title={t('Address and token')}
      description={t(
        'website-address-hint',
        'What your website, mobile app or server needs to call the API.',
      )}
    >
      <dl className="flex flex-col gap-4">
        <InfoRow label={t('API address')}>
          <Copyable value={address} />
        </InfoRow>
        <InfoRow label={t('Token')}>
          <p className="text-muted-foreground">
            <Trans
              t={t}
              i18nKey="website-token-hint"
              defaults="Make a portal key for this portal in <keys>Settings › API keys › Portal keys</keys>: publishable for a website or mobile app, secret for your server. Trade it at core for a token and send the token as <code>X-Portal-Token</code>"
              components={{
                keys: <Link to={PORTAL_KEYS_PATH} className="text-primary hover:underline" />,
                code: <code className="font-mono text-xs text-foreground" />,
              }}
            />
          </p>
        </InfoRow>
        <InfoRow
          label={t('Customer sign-in address')}
          hint={
            <Trans
              t={t}
              i18nKey="website-me-hint"
              defaults="Signed-in customers also send their customer token to <code>/portal/v1/me</code>"
              components={{ code: <code className="font-mono text-foreground" /> }}
            />
          }
        >
          <Copyable value={signInAddress()} />
        </InfoRow>
      </dl>
    </Section>
  );
};
