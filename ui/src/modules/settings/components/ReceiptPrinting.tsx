import { IconExternalLink } from '@tabler/icons-react';
import { buttonVariants, ReceiptPrintSettings } from 'erxes-ui';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';
import { PLUGIN } from '~/orpc.ts';
import { Section } from '@/settings/components/form/Section.tsx';

/** Core's eBarimt integration, which issues the folios' receipts. */
const EBARIMT_PATH = '/settings/integrations/ebarimt';

/**
 * Settings › Receipt printing: how the folios' eBarimt receipts print, with core's editor and a
 * live preview. Its own page, as the editor saves on its own. The link to eBarimt's setup stays
 * once it is set up, so its numbers and tax codes can still be changed from here.
 */
export const ReceiptPrinting = () => {
  const { t } = useTranslation('pms');

  return (
    <Section
      id="receipts"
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
