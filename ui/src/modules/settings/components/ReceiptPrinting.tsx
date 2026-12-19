import { ReceiptPrintSettings } from 'erxes-ui';
import { useTranslation } from 'react-i18next';
import { PLUGIN } from '~/orpc.ts';
import { Section } from '@/settings/components/form/Section.tsx';

/**
 * Settings › Receipt printing: how the folios' eBarimt receipts print, with core's editor and a
 * live preview. Its own page, as the editor saves on its own; before eBarimt is set up, core's
 * editor says so and links to the setup.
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
    >
      <ReceiptPrintSettings plugin={PLUGIN} />
    </Section>
  );
};
