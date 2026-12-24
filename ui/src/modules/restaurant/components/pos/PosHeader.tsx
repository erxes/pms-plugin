import { IconMaximize, IconMinimize, IconPencil, IconToolsKitchen2 } from '@tabler/icons-react';
import { Button, buttonVariants, Separator, TabButton } from 'erxes-ui';
import { useTranslation } from 'react-i18next';
import { Link, useSearchParams } from 'react-router-dom';
import type { ActiveProperty } from '~/components/Page.tsx';
import { useAccess } from '~/lib/access.tsx';
import { hallPath } from '@/restaurant/components/OutletHalls.tsx';
import { OutletTabs } from '@/restaurant/components/screen/Screen.tsx';
import { useOutletChoice } from '@/restaurant/hooks/useOutletChoice.ts';
import type { PosPane } from '@/restaurant/hooks/usePosPane.ts';
import { ShiftBar } from '@/shifts/components/ShiftBar.tsx';

/** The outlets, then whether the left of the register shows the tables or the menu. */
export const PosNav = ({
  propertyId,
  pane,
  onPane,
}: {
  propertyId: string;
  pane: PosPane;
  onPane: (pane: PosPane) => void;
}) => {
  const { t } = useTranslation('pms');
  const { outlets } = useOutletChoice(propertyId);

  const panes = [
    { key: 'tables', label: t('pos-pane-tables', 'Tables') },
    { key: 'menu', label: t('Menu') },
  ] as const;

  return (
    <>
      <OutletTabs propertyId={propertyId} />
      {outlets.length > 1 && <Separator orientation="vertical" className="hidden h-4 sm:block" />}
      <nav aria-label={t('pos-panes', 'Register')} className="flex items-center gap-1">
        {panes.map((one) => (
          <TabButton
            key={one.key}
            active={pane === one.key}
            aria-pressed={pane === one.key}
            onClick={() => onPane(one.key)}
          >
            {one.label}
          </TabButton>
        ))}
      </nav>
    </>
  );
};

/** The hall on the floor, as its own floor plan for a manager to change. */
const FloorPlanLink = ({ pane }: { pane: PosPane }) => {
  const { t } = useTranslation('pms');
  const [params] = useSearchParams();
  const hall = params.get('hall');
  const outlet = params.get('outlet');

  if (!useAccess().can('pms.hall.manage') || pane !== 'tables') return null;

  const to = hall
    ? hallPath(hall)
    : `/pms/settings/floor-plans${outlet ? `?${new URLSearchParams({ outlet })}` : ''}`;

  return (
    <Link to={to} className={buttonVariants({ variant: 'outline' })}>
      <IconPencil />
      {t('edit-floor', 'Edit floor plan')}
    </Link>
  );
};

const KitchenLink = () => {
  const { t } = useTranslation('pms');
  const [params] = useSearchParams();
  const outlet = params.get('outlet');

  if (!useAccess().can('pms.kitchen.work')) return null;

  return (
    <Link
      to={`/pms/kitchen${outlet ? `?${new URLSearchParams({ outlet })}` : ''}`}
      aria-label={t('Kitchen')}
      title={t('Kitchen')}
      className={buttonVariants({ variant: 'outline', size: 'icon' })}
    >
      <IconToolsKitchen2 />
    </Link>
  );
};

/** The shift, the floor plan's editor, the kitchen and full screen, the same in full screen. */
export const PosActions = ({
  property,
  pane,
  full,
  onFull,
}: {
  property: ActiveProperty;
  pane: PosPane;
  full: boolean;
  onFull: () => void;
}) => {
  const { t } = useTranslation('pms');
  const label = full ? t('Exit full screen') : t('Full screen');

  return (
    <>
      <ShiftBar propertyId={property.id} currency={property.currency} />
      <FloorPlanLink pane={pane} />
      <KitchenLink />
      <Button
        type="button"
        variant="outline"
        size="icon"
        aria-label={label}
        title={label}
        onClick={onFull}
      >
        {full ? <IconMinimize /> : <IconMaximize />}
      </Button>
    </>
  );
};
