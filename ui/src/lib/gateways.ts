import { useTranslation } from 'react-i18next';

/** Core's gateway for trying payments out: nothing is charged, core marks its invoice paid. */
export const TEST_GATEWAY = 'test';

/** Who runs a gateway, as guests know it; core's test one charges nothing. */
export const useProviderName = () => {
  const { t } = useTranslation('pms');

  return (gateway: { key: string; integrationName: string }) =>
    gateway.key === TEST_GATEWAY
      ? t('test-gateway', 'Test: nothing is charged')
      : gateway.integrationName;
};
