import {
  type Icon,
  IconArmchair,
  IconChefHat,
  IconLayoutBoard,
  IconToolsKitchen2,
} from '@tabler/icons-react';
import { buttonVariants, Empty } from 'erxes-ui';
import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';
import { Blank } from '~/components/Blank.tsx';
import { type Need, useAccess } from '~/lib/access.tsx';
import { propertySearch, useProperty } from '~/lib/property.tsx';
import { hallPath } from '@/restaurant/components/OutletHalls.tsx';
import type { Hall } from '@/restaurant/types.ts';

interface Shown {
  icon: Icon;
  title: string;
  hint: string;
  action?: ReactNode;
}

/** A work area with nothing to show: the full-size state the restaurant screens share. */
export const AreaEmpty = ({ icon: ShownIcon, title, hint, action }: Shown) => (
  <Empty className="flex-1">
    <Empty.Header>
      <Empty.Media variant="icon">
        <ShownIcon />
      </Empty.Media>
      <Empty.Title>{title}</Empty.Title>
      <Empty.Description>{hint}</Empty.Description>
    </Empty.Header>
    {action && <Empty.Content>{action}</Empty.Content>}
  </Empty>
);

interface Missing {
  icon: Icon;
  title: string;
  /** How to fill it, for a member who may set it up. */
  hint: string;
  /** Where it is set up, and who may. */
  to: string;
  label: string;
  need: Need;
  /** A work area takes the full-size state; a panel section the small one. */
  size?: 'area' | 'section';
}

/**
 * Something the restaurant screens wait on: what is missing and a link to where it is set up.
 * A member who may not set it up is told who does instead.
 */
const NotSetUp = ({ icon: MissingIcon, title, hint, to, label, need, size = 'area' }: Missing) => {
  const { t } = useTranslation('pms');
  const allowed = useAccess().can(need);
  const { property } = useProperty();
  const line = allowed ? hint : t('setup-ask-manager', 'A manager sets this up in Settings.');

  const action = allowed && (
    <Link
      to={`${to}${propertySearch(property?.id)}`}
      className={buttonVariants({ variant: size === 'area' ? 'default' : 'secondary' })}
    >
      {label}
    </Link>
  );

  if (size === 'section')
    return <Blank icon={MissingIcon} title={title} hint={line} action={action} />;

  return <AreaEmpty icon={MissingIcon} title={title} hint={line} action={action} />;
};

/** The property has no restaurant or bar to work at. */
export const NoOutlets = () => {
  const { t } = useTranslation('pms');

  return (
    <NotSetUp
      icon={IconChefHat}
      title={t('no-outlets', 'No restaurants or bars yet')}
      hint={t('no-outlets-open-hint', 'Add a restaurant or bar in Outlets, or turn one back on.')}
      to="/pms/settings/outlets"
      label={t('Outlets')}
      need="pms.outlet.manage"
    />
  );
};

/** The outlet has no hall, so it has no tables to seat or book. */
export const NoHalls = ({ hint }: { hint: string }) => {
  const { t } = useTranslation('pms');

  return (
    <NotSetUp
      icon={IconLayoutBoard}
      title={t('no-halls', 'No halls yet')}
      hint={hint}
      to="/pms/settings/floor-plans"
      label={t('Floor plans')}
      need="pms.hall.manage"
    />
  );
};

/** A hall with no tables yet: a manager draws them on its plan. */
export const NoTables = ({ hall }: { hall: Hall }) => {
  const { t } = useTranslation('pms');

  return (
    <NotSetUp
      icon={IconArmchair}
      title={t('no-hall-tables', 'No tables in {{hall}}', { hall: hall.name })}
      hint={t('no-hall-tables-hint', 'Place the tables on its floor plan to seat guests here.')}
      to={hallPath(hall.id)}
      label={t('edit-floor', 'Edit floor plan')}
      need="pms.hall.manage"
    />
  );
};

/** The outlet sells nothing yet, so there is nothing to order. */
export const NoMenu = ({ size }: { size?: Missing['size'] }) => {
  const { t } = useTranslation('pms');

  return (
    <NotSetUp
      icon={IconToolsKitchen2}
      title={t('menu-empty-outlet-short', 'No dishes or drinks yet')}
      hint={t(
        'menu-empty-setup',
        'Add what this outlet sells to its menu, then order from it here.',
      )}
      to="/pms/settings/menu"
      label={t('menu-set-up', 'Set up the menu')}
      need="pms.outlet.manage"
      size={size}
    />
  );
};
