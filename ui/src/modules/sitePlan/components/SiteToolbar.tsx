import {
  type Icon,
  IconBuilding,
  IconCampfire,
  IconDroplet,
  IconLayoutDashboard,
  IconParking,
  IconPlus,
  IconRoad,
  IconTextSize,
  IconTorii,
  IconTrees,
} from '@tabler/icons-react';
import { Button, DropdownMenu, PageSubHeader } from 'erxes-ui';
import { useTranslation } from 'react-i18next';
import { ZoomButtons } from '@/restaurant/components/floor/editor/ZoomButtons.tsx';
import type { SiteEditor } from '@/sitePlan/hooks/useSiteEditor.ts';
import type { LandmarkKind } from '@/sitePlan/types.ts';
import { useLandmarkNames } from './Landmarks.tsx';

const LANDMARKS: { kind: LandmarkKind; icon: Icon }[] = [
  { kind: 'building', icon: IconBuilding },
  { kind: 'gate', icon: IconTorii },
  { kind: 'parking', icon: IconParking },
  { kind: 'road', icon: IconRoad },
  { kind: 'trees', icon: IconTrees },
  { kind: 'water', icon: IconDroplet },
  { kind: 'campfire', icon: IconCampfire },
  { kind: 'area', icon: IconLayoutDashboard },
  { kind: 'text', icon: IconTextSize },
];

/** The bar above the drawing: landmarks to add, and the view. */
export const SiteToolbar = ({ editor }: { editor: SiteEditor }) => {
  const { t } = useTranslation('pms');
  const names = useLandmarkNames();

  return (
    <PageSubHeader>
      <div className="flex w-full items-center gap-2">
        <DropdownMenu>
          <DropdownMenu.Trigger render={<Button variant="ghost" size="sm" />}>
            <IconPlus />
            {t('add-landmark', 'Add to the land')}
          </DropdownMenu.Trigger>
          <DropdownMenu.Content align="start">
            {LANDMARKS.map(({ kind, icon: KindIcon }) => (
              <DropdownMenu.Item key={kind} onClick={() => editor.addLandmark(kind)}>
                <KindIcon />
                {names[kind]}
              </DropdownMenu.Item>
            ))}
          </DropdownMenu.Content>
        </DropdownMenu>
        <div className="ml-auto">
          <ZoomButtons view={editor.view} />
        </div>
      </div>
    </PageSubHeader>
  );
};
