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
        <DropdownMenu.Trigger render={<Sidebar.MenuButton tooltip={property.name} />}>
          <IconBuilding aria-hidden />
          <span className="min-w-0 flex-1 truncate">{property.name}</span>
          <span className="sr-only">{t('Switch property', 'Switch property')}</span>
          <IconSelector
            className="text-muted-foreground group-data-[collapsible=icon]:hidden"
            aria-hidden
          />
        </DropdownMenu.Trigger>
        <DropdownMenu.Content
          align="start"
          className="max-h-80 w-(--anchor-width) min-w-48 max-w-sm overflow-y-auto"
        >
          <DropdownMenu.Label>{t('Properties')}</DropdownMenu.Label>
          <DropdownMenu.RadioGroup value={property.id} onValueChange={switchProperty}>
            {properties.map((candidate) => (
              <DropdownMenu.RadioItem key={candidate.id} value={candidate.id}>
                <IconBuilding aria-hidden />
                <span className="min-w-0 truncate">{candidate.name}</span>
              </DropdownMenu.RadioItem>
            ))}
          </DropdownMenu.RadioGroup>
          <DropdownMenu.Separator />
          <DropdownMenu.LinkItem render={<Link to="/pms" />}>
            <IconList aria-hidden />
            {t('All properties')}
          </DropdownMenu.LinkItem>
        </DropdownMenu.Content>
      </DropdownMenu>
    </Sidebar.MenuItem>
  );
};
