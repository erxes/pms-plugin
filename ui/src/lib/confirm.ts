import { useTranslation } from 'react-i18next';

/**
 * erxes-ui's confirm dialog writes its buttons in English unless told: spread these into
 * its `options`. "Never mind", not "Cancel", since many of its questions are about cancelling.
 */
export const useConfirmLabels = () => {
  const { t } = useTranslation('pms');

  return { okLabel: t('Confirm'), cancelLabel: t('dismiss', 'Never mind') };
};
