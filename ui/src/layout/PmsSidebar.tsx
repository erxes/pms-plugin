import { IconChevronDown } from '@tabler/icons-react';
import { useQuery } from '@tanstack/react-query';
import {
  Badge,
  cn,
  NavigationMenuLinkItem,
  Sidebar,
  Skeleton,
  storedFamily,
  useFormat,
} from 'erxes-ui';
import { useAtom } from 'jotai';
import { useTranslation } from 'react-i18next';
import { Link, useLocation } from 'react-router-dom';
import { NavLabel } from './NavLabel.tsx';
import { z } from 'zod';
import type { Outputs } from '~/lib/api.ts';
import { MTO_ACCESS, SHIFTS_ACCESS, useAccess } from '~/lib/access.tsx';
import { PROPERTY_QUERY, propertySearch, useProperty, useWorkplace } from '~/lib/property.tsx';
import { useTillSettings } from '~/lib/settings.ts';
import { orpc } from '~/orpc.ts';
import {
  MTO_REGISTRATION,
  NAV,
  NAV_ENTRIES,
  NAV_GROUPS,
  type NavFold,
  type NavLink,
} from './nav.ts';
import { PropertySwitcher } from './PropertySwitcher.tsx';

type Waiting = Outputs['waiting']['counts'] | undefined;

/** Whether each fold of the sidebar is shut, kept in this browser; open until shut. */
const foldedState = storedFamily({ key: 'pms:nav-folded', schema: z.boolean(), initial: false });

/** What waits at the chosen property, refreshed each minute and after every change. */
const useWaiting = (): Waiting => {
  const { can } = useAccess();
  const allowed = can('pms.property.view');
  const { property } = useProperty(allowed);

  return useQuery({
    ...orpc.waiting.counts.queryOptions({ input: { propertyId: property?.id ?? '' } }),
    enabled: allowed && property !== undefined,
    refetchInterval: 60_000,
  }).data;
};

const countOf = (waiting: Waiting, link: NavLink) =>
  link.count === undefined ? 0 : (waiting?.[link.count] ?? 0);

/** How many wait on a page, beside its name; nothing when none do. */
const Count = ({ count }: { count: number }) => {
  const { t } = useTranslation('pms');
  const format = useFormat();

  if (!count) return null;

  return (
    <Badge
      variant="secondary"
      className="ml-auto"
      aria-label={t('waiting-count', '{{count}} waiting', { count })}
    >
      {format.number(count)}
    </Badge>
  );
};

/** The address of a page, keeping the chosen property. */
const usePageLinks = () => {
  const { pathname, search } = useLocation();
  const keep = propertySearch(new URLSearchParams(search).get(PROPERTY_QUERY) ?? undefined);

  return {
    to: (link: NavLink) => `/pms/${link.path}${keep}`,
    isIn: (link: NavLink) =>
      pathname === `/pms/${link.path}` || pathname.startsWith(`/pms/${link.path}/`),
  };
};

/** A row that folds open to its pages; shut, it lights up and counts for the page inside. */
const FoldItem = ({
  entry,
  links,
  waiting,
}: {
  entry: NavFold;
  links: NavLink[];
  waiting: Waiting;
}) => {
  const { t } = useTranslation('pms');
  const [folded, setFolded] = useAtom(foldedState(entry.fold));
  const page = usePageLinks();
  const inside = links.some(page.isIn);
  const Icon = entry.icon;

  return (
    <Sidebar.MenuItem>
      <Sidebar.MenuButton
        isActive={inside && folded}
        aria-expanded={!folded}
        onClick={() => setFolded(!folded)}
      >
        <Icon className="text-accent-foreground" />
        <span className="min-w-0 flex-1 truncate">{t(entry.name)}</span>
        {folded && <Count count={links.reduce((sum, link) => sum + countOf(waiting, link), 0)} />}
        <IconChevronDown
          className={cn(
            'size-4 shrink-0 text-muted-foreground transition-transform',
            folded && '-rotate-90',
          )}
          aria-hidden
        />
      </Sidebar.MenuButton>
      {!folded && (
        <Sidebar.Sub>
          {links.map((link) => {
            const LinkIcon = link.icon;

            return (
              <Sidebar.SubItem key={link.path}>
                <Sidebar.SubButton
                  isActive={page.isIn(link)}
                  aria-current={page.isIn(link) ? 'page' : undefined}
                  render={<Link to={page.to(link)} />}
                >
                  <LinkIcon />
                  <span className="min-w-0 flex-1 truncate">{t(link.name)}</span>
                  <Count count={countOf(waiting, link)} />
                </Sidebar.SubButton>
              </Sidebar.SubItem>
            );
          })}
        </Sidebar.Sub>
      )}
    </Sidebar.MenuItem>
  );
};

const NavGroups = ({ allowed }: { allowed: (link: NavLink) => boolean }) => {
  const { t } = useTranslation('pms');
  const page = usePageLinks();

  return NAV_GROUPS.map((group) => {
    const links = group.links.filter(allowed);

    return links.length ? (
      <Sidebar.Group key={group.name} variant="compact">
        <Sidebar.GroupLabel>{t(group.name)}</Sidebar.GroupLabel>
        <Sidebar.GroupContent>
          <Sidebar.Menu>
            {links.map((link) => (
              <NavigationMenuLinkItem
                key={link.path}
                to={page.to(link)}
                isActive={page.isIn(link)}
                icon={link.icon}
                name={t(link.name)}
                label={<NavLabel>{t(link.name)}</NavLabel>}
              />
            ))}
          </Sidebar.Menu>
        </Sidebar.GroupContent>
      </Sidebar.Group>
    ) : null;
  });
};

/** The property switcher, then every page the member may open, counts beside what waits. */
export const PmsSidebar = () => {
  const { t } = useTranslation('pms');
  const { can, error, loading, mtoConnected } = useAccess();
  const waiting = useWaiting();
  const page = usePageLinks();
  const { propertyId } = useWorkplace();
  const propertyType = useProperty(can('pms.property.view')).property?.type;
  const settings = useTillSettings(can(SHIFTS_ACCESS) ? propertyId : undefined).data;

  if (loading) {
    return (
      <div className="flex flex-col gap-2 p-3">
        {NAV.slice(0, 6).map(({ path }) => (
          <Skeleton key={path} className="h-5 w-32" />
        ))}
      </div>
    );
  }

  const allowed = (link: NavLink) =>
    (error !== null || can(link.action)) &&
    (!link.setting || settings?.[link.setting] === true) &&
    (!link.propertyTypes ||
      (propertyType !== undefined && link.propertyTypes.includes(propertyType))) &&
    // Until MTO is connected only its registration shows: the page says what MTO is and how to connect.
    (link.action !== MTO_ACCESS || mtoConnected || link.path === MTO_REGISTRATION);

  return (
    <>
      <Sidebar.Group variant="flush">
        <Sidebar.GroupContent>
          <Sidebar.Menu>
            {can('pms.property.view') && <PropertySwitcher />}
            {NAV_ENTRIES.map((entry) => {
              if ('fold' in entry) {
                const links = entry.links.filter(allowed);

                return links.length ? (
                  <FoldItem key={entry.fold} entry={entry} links={links} waiting={waiting} />
                ) : null;
              }

              return allowed(entry) ? (
                <NavigationMenuLinkItem
                  key={entry.path}
                  to={page.to(entry)}
                  isActive={page.isIn(entry)}
                  icon={entry.icon}
                  name={t(entry.name)}
                  label={<NavLabel>{t(entry.name)}</NavLabel>}
                >
                  <Count count={countOf(waiting, entry)} />
                </NavigationMenuLinkItem>
              ) : null;
            })}
          </Sidebar.Menu>
        </Sidebar.GroupContent>
      </Sidebar.Group>
      <NavGroups allowed={allowed} />
    </>
  );
};
