import { IconBuilding, IconList, IconSelector } from '@tabler/icons-react';
import { useQueryClient } from '@tanstack/react-query';
import { DropdownMenu, Sidebar, useConfirm } from 'erxes-ui';
import { useEffect } from 'react';
import { useTranslation } from 'react-i18next';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { useAccess } from '~/lib/access.tsx';
import { useProperty } from '~/lib/property.tsx';
import { keptOnSwitch, paramsAfterSwitch } from '~/lib/propertyChoice.ts';
import { clearUnsaved, hasUnsaved } from '~/lib/unsaved.ts';

/**
 * Moves the page to another property. Unsaved edits belong to the property they were made in,
 * so it asks before dropping them; it then forgets every cached query of the previous property
 * and the open panel, filters and picks that point at its records.
 */
const useSwitchProperty = () => {
  const { t } = useTranslation('pms');
  const { pathname, search } = useLocation();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { confirm } = useConfirm();

  const go = (id: string) => {
    clearUnsaved();
    queryClient.removeQueries({ predicate: (query) => !keptOnSwitch(query.queryKey) });

    const inSettings = pathname.startsWith('/pms/settings/');
    const section = inSettings ? pathname : pathname.split('/').slice(0, 3).join('/');

    void navigate({
      pathname: section === '/pms/properties' ? '/pms/overview' : section,
      search: paramsAfterSwitch(new URLSearchParams(search), id).toString(),
    });
  };

  return (id: string) => {
    if (!hasUnsaved()) return go(id);

    void confirm({
      message: t('switch-discard', 'Discard unsaved changes and switch property?'),
      options: {
        okLabel: t('switch-discard-ok', 'Discard and switch'),
        cancelLabel: t('stay-here', 'Stay'),
        variants: { ok: 'destructive' },
      },
    }).then(() => go(id));
  };
};

export const PropertySwitcher = () => {
  const { t } = useTranslation('pms');
  const { property, properties, choose, linked } = useProperty();
  const linkedId = linked?.id;
  const switchProperty = useSwitchProperty();
  const { allProperties } = useAccess();

  useEffect(() => {
    if (linkedId) choose(linkedId);
  }, [choose, linkedId]);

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
            <DropdownMenu.RadioGroup value={property.id} onValueChange={switchProperty}>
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
