import { IconExternalLink } from '@tabler/icons-react';
import { buttonVariants, ReceiptPrintSettings } from 'erxes-ui';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';
import { PLUGIN } from '~/orpc.ts';
import { Section } from '@/settings/components/form/Section.tsx';

/** Core's eBarimt integration, which issues the folios' receipts. */
const EBARIMT_PATH = '/settings/integrations/ebarimt';

/**
 * Settings › Tax and receipts: how the folios' eBarimt receipts print, with core's editor and a
 * live preview. Outside the settings form, as the editor saves on its own.
 */
export const ReceiptPrinting = () => {
  const { t } = useTranslation('pms');

  return (
    <Section
      id="tax"
      title={t('Printing')}
      description={t(
        'printing-hint',
        'How the folios’ eBarimt receipts print: the paper, the parts and your text.',
      )}
      action={
        <Link to={EBARIMT_PATH} className={buttonVariants({ variant: 'outline' })}>
          <IconExternalLink />
          {t('Set up e-barimt')}
        </Link>
      }
    >
      <ReceiptPrintSettings plugin={PLUGIN} />
    </Section>
  );
};
