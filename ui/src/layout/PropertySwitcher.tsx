import { IconBuilding, IconList, IconSelector } from '@tabler/icons-react';
import { DropdownMenu, Sidebar } from 'erxes-ui';
import { useEffect } from 'react';
import { useTranslation } from 'react-i18next';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { PROPERTY_QUERY, useProperty } from '~/lib/property.tsx';

const useSwitchProperty = () => {
  const { pathname, search } = useLocation();
  const navigate = useNavigate();

  return (id: string) => {
    const params = new URLSearchParams(search);
    const inSettings = pathname.startsWith('/pms/settings/');
    const section = inSettings ? pathname : pathname.split('/').slice(0, 3).join('/');

    params.set(PROPERTY_QUERY, id);

    if (!inSettings) {
      // Saved views, filters and open records may refer to the previous property.
      for (const key of ['view', 'advanced', 'searchValue', 'panel']) params.delete(key);
    }

    void navigate({
      pathname: section === '/pms/properties' ? '/pms/overview' : section,
      search: params.toString(),
    });
  };
};

export const PropertySwitcher = () => {
  const { t } = useTranslation('pms');
  const { property, properties, choose, linked } = useProperty();
  const linkedId = linked?.id;
  const switchProperty = useSwitchProperty();

  useEffect(() => {
    if (linkedId) choose(linkedId);
  }, [choose, linkedId]);

  if (!property) return null;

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
