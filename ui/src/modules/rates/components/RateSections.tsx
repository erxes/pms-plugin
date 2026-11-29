import { TabButton } from 'erxes-ui';
import { createSerializer } from 'nuqs';
import { useTranslation } from 'react-i18next';
import { Link, useLocation } from 'react-router-dom';
import { RATE_SECTIONS, rateParams } from '@/rates/states/rateParams.ts';

type Section = (typeof RATE_SECTIONS)[number];

const serialize = createSerializer(rateParams);

/** The Rates page's sections, as links beside the breadcrumb. */
export const RateSections = ({ active }: { active: Section }) => {
  const { t } = useTranslation('pms');
  const { search } = useLocation();

  const labels: Record<Section, string> = {
    plans: t('Rate plans'),
    restrictions: t('Restrictions'),
  };

  return (
    <nav aria-label={t('Rates')} className="flex flex-wrap items-center gap-1">
      {RATE_SECTIONS.map((section) => (
        <TabButton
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
