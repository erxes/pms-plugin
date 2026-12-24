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
    restaurant: t('Restaurant'),
    channels: t('Channels'),
    staff: t('Staff'),
    outstanding: t('Outstanding balance'),
    closed: t('Day close'),
    bank: t('Bank reconciliation'),
  };

  const allowed = (section: Section) => {
    if (section === 'outstanding') return can('pms.folio.view');

    if (section === 'bank') return can(['pms.folio.view', 'pms.payment.manage']);

    return true;
  };

  return (
    <nav
      aria-label={t('Reports')}
      className="flex min-w-0 items-center gap-1 overflow-x-auto sm:flex-wrap"
    >
      {REPORT_SECTIONS.filter(allowed).map((section) => (
        <TabButton
          className="shrink-0"
          key={section}
          active={section === active}
          aria-current={section === active ? 'page' : undefined}
          render={<Link to={serialize(search, { section })} />}
        >
          {labels[section]}
        </TabButton>
      ))}
    </nav>
  );
};
