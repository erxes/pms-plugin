import { IconBuilding, IconList, IconSelector } from '@tabler/icons-react';
import { useQueryClient } from '@tanstack/react-query';
import { DropdownMenu, Sidebar, useConfirm } from 'erxes-ui';
import { useEffect, useRef } from 'react';
import { useTranslation } from 'react-i18next';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { useAccess } from '~/lib/access.tsx';
import { PROPERTY_QUERY, useChooseProperty, useProperty } from '~/lib/property.tsx';
import { forgottenOnSwitch, paramsAfterSwitch } from '~/lib/propertyChoice.ts';
import { hasUnsaved } from '~/lib/unsaved.ts';
import { orpc } from '~/orpc.ts';

/** Cached queries that hold no property's records, kept by a switch. */
const KEPT = {
  plugin: orpc.key(),
  kept: [orpc.property.list.key(), orpc.settings.me.key()],
};

/**
 * Moves the tab to another property, from the menu or from a link or Back. Unsaved edits belong
 * to the property they were made in, so it asks before dropping them; it then forgets the plugin's
 * cached queries of the previous property and the open panel, filters and picks that point at its
 * records. A link keeps its page; the menu goes to the same section of the other property.
 */
const useSwitchProperty = () => {
  const { t } = useTranslation('pms');
  const { pathname, search } = useLocation();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { confirm } = useConfirm();
  const choose = useChooseProperty();

  const go = (id: string, fromLink: boolean) => {
    queryClient.removeQueries({ predicate: (query) => forgottenOnSwitch(query.queryKey, KEPT) });
    choose(id);

    const inSettings = pathname.startsWith('/pms/settings/');
    const section = inSettings || fromLink ? pathname : pathname.split('/').slice(0, 3).join('/');

    void navigate(
      {
        pathname: section === '/pms/properties' ? '/pms/overview' : section,
        search: paramsAfterSwitch(new URLSearchParams(search), id).toString(),
      },
      { replace: fromLink },
    );
  };

  /**
   * `from` is the property a link or Back would move the tab away from. While the member
   * decides, the address goes back to it, so declining leaves the tab as it was.
   */
  return (id: string, from?: string) => {
    if (!hasUnsaved()) return go(id, Boolean(from));

    if (from) {
      const params = new URLSearchParams(search);

      params.set(PROPERTY_QUERY, from);
      void navigate({ pathname, search: params.toString() }, { replace: true });
    }

    void confirm({
      message: t('switch-discard', 'Discard unsaved changes and switch property?'),
      options: {
        okLabel: t('switch-discard-ok', 'Discard and switch'),
        cancelLabel: t('stay-here', 'Stay'),
        variants: { ok: 'destructive' },
      },
    }).then(() => go(id, Boolean(from)));
  };
};

export const PropertySwitcher = () => {
  const { t } = useTranslation('pms');
  const { property, properties, requested, settled } = useProperty();
  const choose = useChooseProperty();
  const switchProperty = useSwitchProperty();
  const { allProperties } = useAccess();
  const currentId = property?.id;
  const requestedId = requested?.id;
  // The `?property=` last acted on, so a re-render does not ask twice.
  const handled = useRef<string | undefined>(undefined);

  useEffect(() => {
    if (!currentId) return;

    // A tab's first property becomes its own; later links and Back ask to switch.
    if (!settled) {
      handled.current = requestedId;

      return choose(requestedId ?? currentId);
    }

    if (!requestedId || requestedId === handled.current) return;

    handled.current = requestedId;

    if (requestedId === currentId) return;

    // Until the member decides, the address shows this property again; the same link can ask later.
    handled.current = currentId;
    switchProperty(requestedId, currentId);
  });

  if (!property) return null;

  // A member tied to one property works only there: the name, with nothing to switch to.
  if (!allProperties) {
    return (
      <Sidebar.MenuItem className="mb-2">
        <Sidebar.MenuButton size="lg" tooltip={property.name} render={<div />}>
          <IconBuilding className="text-muted-foreground" aria-hidden />
          <span className="min-w-0 flex-1 truncate">{property.name}</span>
        </Sidebar.MenuButton>
      </Sidebar.MenuItem>
    );
  }

  return (
    <Sidebar.MenuItem className="mb-2">
      <DropdownMenu>
        <DropdownMenu.Trigger render={<Sidebar.MenuButton size="lg" tooltip={property.name} />}>
          <IconBuilding className="text-muted-foreground" aria-hidden />
          <span className="min-w-0 flex-1 truncate">{property.name}</span>
          <span className="sr-only">{t('Switch property', 'Switch property')}</span>
          <IconSelector
            className="text-muted-foreground group-data-[collapsible=icon]:hidden"
            aria-hidden
          />
        </DropdownMenu.Trigger>
        <DropdownMenu.Content
          align="start"
          sideOffset={6}
          className="flex max-h-popup w-(--anchor-width) min-w-48 max-w-sm flex-col overflow-hidden"
        >
          <DropdownMenu.Label className="shrink-0">{t('Properties')}</DropdownMenu.Label>
          <div className="styled-scroll min-h-0 overflow-y-auto overscroll-contain">
            <DropdownMenu.RadioGroup
              value={property.id}
              onValueChange={(id: string) => switchProperty(id)}
            >
              {properties.map((candidate) => (
                <DropdownMenu.RadioItem key={candidate.id} value={candidate.id} className="group">
                  <span
                    className="grid size-6 shrink-0 place-items-center rounded bg-muted text-muted-foreground group-data-checked:bg-primary/10 group-data-checked:text-primary-text"
                    aria-hidden
                  >
                    <IconBuilding className="size-4" />
                  </span>
                  <span className="min-w-0 truncate">{candidate.name}</span>
                </DropdownMenu.RadioItem>
              ))}
            </DropdownMenu.RadioGroup>
          </div>
          <DropdownMenu.Separator className="shrink-0" />
          <DropdownMenu.LinkItem className="shrink-0" render={<Link to="/pms" />}>
            <IconList aria-hidden />
            {t('All properties')}
          </DropdownMenu.LinkItem>
        </DropdownMenu.Content>
      </DropdownMenu>
    </Sidebar.MenuItem>
  );
};
