import { IconChartPie, IconTable, IconTool } from '@tabler/icons-react';
import { PageSubHeader, Tabs } from 'erxes-ui';
import { useTranslation } from 'react-i18next';

export const ReportSections = () => {
  const { t } = useTranslation('pms');

  return (
    <PageSubHeader variant="flush" className="overflow-x-auto">
      <Tabs.List variant="flush" aria-label={t('Reports')}>
        <Tabs.Trigger value="daily">
          <IconTable className="size-4" aria-hidden />
          {t('By day')}
        </Tabs.Trigger>
        <Tabs.Trigger value="breakdown">
          <IconChartPie className="size-4" aria-hidden />
          {t('Report breakdown')}
        </Tabs.Trigger>
        <Tabs.Trigger value="operations">
          <IconTool className="size-4" aria-hidden />
          {t('Operations')}
        </Tabs.Trigger>
      </Tabs.List>
    </PageSubHeader>
  );
};
