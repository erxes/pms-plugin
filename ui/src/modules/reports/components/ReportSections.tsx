import { useAccess } from '~/lib/access.tsx';
import { TabButton } from 'erxes-ui';
import { createSerializer } from 'nuqs';
import { useTranslation } from 'react-i18next';
import { Link, useLocation } from 'react-router-dom';
import { REPORT_SECTIONS, reportParams } from '@/reports/states/reportParams.ts';

type Section = (typeof REPORT_SECTIONS)[number];

const serialize = createSerializer(reportParams);

/** The report's sections, as links beside the breadcrumb that keep the chosen period. */
export const ReportSections = ({ active }: { active: Section }) => {
  const { t } = useTranslation('pms');
  const { can } = useAccess();
  const { search } = useLocation();

  const labels: Record<Section, string> = {
    overview: t('Overview'),
    daily: t('By day'),
    forecast: t('Forecast'),
    sales: t('Sales'),
    channels: t('Channels'),
    staff: t('Staff'),
    outstanding: t('Outstanding balance'),
    closed: t('Day close'),
  };

  return (
    <nav aria-label={t('Reports')} className="flex flex-wrap items-center gap-1">
      {REPORT_SECTIONS.filter((section) => section !== 'outstanding' || can('pms.folio.view')).map(
        (section) => (
          <TabButton
            key={section}
            active={section === active}
            aria-current={section === active ? 'page' : undefined}
            render={<Link to={serialize(search, { section })} />}
          >
            {labels[section]}
          </TabButton>
        ),
      )}
    </nav>
  );
};
