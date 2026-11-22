import { IconBuilding, IconList, IconSelector } from '@tabler/icons-react';
import { DropdownMenu, Sidebar } from 'erxes-ui';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';
import { PROPERTY_SETTINGS } from '@/settings/utils/sections.ts';
import { useAccess } from '~/lib/access.tsx';
import { useProperty } from '~/lib/property.tsx';

export const PropertySwitcher = () => {
  const { t } = useTranslation('pms');
  const { can } = useAccess();
  const { property, properties, multiple, choose } = useProperty();

  if (!property || !multiple) return null;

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
          <DropdownMenu.RadioGroup value={property.id} onValueChange={(id) => choose(id)}>
            {properties.map((candidate) => (
              <DropdownMenu.RadioItem key={candidate.id} value={candidate.id}>
                <IconBuilding aria-hidden />
                <span className="min-w-0 truncate">{candidate.name}</span>
              </DropdownMenu.RadioItem>
            ))}
          </DropdownMenu.RadioGroup>
          {can('pms.settings.manage') && (
            <>
              <DropdownMenu.Separator />
              <DropdownMenu.LinkItem render={<Link to={PROPERTY_SETTINGS} />}>
                <IconList aria-hidden />
                {t('All properties')}
              </DropdownMenu.LinkItem>
            </>
          )}
        </DropdownMenu.Content>
      </DropdownMenu>
    </Sidebar.MenuItem>
  );
};
