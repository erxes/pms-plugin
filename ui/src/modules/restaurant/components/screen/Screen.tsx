import { IconMaximize, IconMinimize } from '@tabler/icons-react';
import { Button, TabButton } from 'erxes-ui';
import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useOutletChoice } from '@/restaurant/hooks/useOutletChoice.ts';

const MINUTE_MS = 60_000;

/** The time now, a minute at a time, for a screen that counts how long tables wait. */
export const useNow = (every = MINUTE_MS) => {
  const [now, setNow] = useState(() => new Date());

  useEffect(() => {
    const timer = setInterval(() => setNow(new Date()), every);

    return () => clearInterval(timer);
  }, [every]);

  return now;
};

/** Minutes as a wait reads: "45 min", "2 h 4 min". */
export const useWaitText = () => {
  const { t } = useTranslation('pms');

  return (minutes: number) =>
    minutes < 60
      ? t('{{count}} min', { count: minutes })
      : t('{{hours}} h {{minutes}} min', {
          hours: Math.floor(minutes / 60),
          minutes: minutes % 60,
        });
};

/** The whole minutes from `from` to `now`, never below zero. */
export const minutesSince = (from: Date | string, now: Date) =>
  Math.max(0, Math.floor((now.getTime() - new Date(from).getTime()) / 60_000));

/** Fills the whole screen with the page, for a tablet at the till or the pass. */
export const FullScreenToggle = () => {
  const { t } = useTranslation('pms');
  const [full, setFull] = useState(() => Boolean(document.fullscreenElement));

  useEffect(() => {
    const changed = () => setFull(Boolean(document.fullscreenElement));

    document.addEventListener('fullscreenchange', changed);

    return () => document.removeEventListener('fullscreenchange', changed);
  }, []);

  const label = full ? t('Exit full screen') : t('Full screen');

  return (
    <Button
      variant="ghost"
      size="icon"
      aria-label={label}
      title={label}
      onClick={() =>
        void (full ? document.exitFullscreen() : document.documentElement.requestFullscreen())
      }
    >
      {full ? <IconMinimize /> : <IconMaximize />}
    </Button>
  );
};

/** The property's open outlets as tabs beside the breadcrumb; the one picked shows. */
export const OutletTabs = ({ propertyId }: { propertyId: string }) => {
  const { t } = useTranslation('pms');
  const { outlets, outlet, choose } = useOutletChoice(propertyId);

  if (outlets.length < 2) return null;

  return (
    <nav aria-label={t('Outlet')} className="flex flex-wrap items-center gap-1">
      {outlets.map((one) => (
        <TabButton
          key={one.id}
          active={one.id === outlet?.id}
          aria-pressed={one.id === outlet?.id}
          onClick={() => choose(one.id)}
        >
          {one.name}
        </TabButton>
      ))}
    </nav>
  );
};
