import { IconChartPie, IconTable, IconTool } from '@tabler/icons-react';
import { PageSubHeader, Tabs } from 'erxes-ui';
import { useTranslation } from 'react-i18next';

export const ReportSections = () => {
  const { t } = useTranslation('pms');

  return (
    <PageSubHeader variant="flush" className="overflow-x-auto">
      <Tabs.List variant="flush" aria-label={t('Reports')}>
        <Tabs.Trigger value="daily">
          <IconTable aria-hidden />
          {t('By day')}
        </Tabs.Trigger>
        <Tabs.Trigger value="breakdown">
          <IconChartPie aria-hidden />
          {t('Report breakdown')}
        </Tabs.Trigger>
        <Tabs.Trigger value="operations">
          <IconTool aria-hidden />
          {t('Operations')}
        </Tabs.Trigger>
      </Tabs.List>
    </PageSubHeader>
  );
};
