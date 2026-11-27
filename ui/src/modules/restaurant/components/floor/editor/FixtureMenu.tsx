import {
  type Icon,
  IconArmchair2,
  IconCashRegister,
  IconChefHat,
  IconCircleDot,
  IconDoor,
  IconGlassFull,
  IconLayoutDashboard,
  IconMicrophone2,
  IconPlant2,
  IconPlus,
  IconStairs,
  IconTextSize,
  IconToiletPaper,
  IconWall,
  IconWindow,
} from '@tabler/icons-react';
import { Button, DropdownMenu } from 'erxes-ui';
import { useTranslation } from 'react-i18next';
import { useFixtureNames } from '@/restaurant/components/floor/Fixtures.tsx';
import type { FixtureKind } from '@/restaurant/types.ts';
import type { Editor } from './useEditor.ts';

/** The menu's groups: the room's structure, then furniture and service points, then marks. */
const GROUPS: { name: string; items: { kind: FixtureKind; icon: Icon }[] }[] = [
  {
    name: 'structure',
    items: [
      { kind: 'wall', icon: IconWall },
      { kind: 'door', icon: IconDoor },
      { kind: 'window', icon: IconWindow },
      { kind: 'pillar', icon: IconCircleDot },
      { kind: 'stairs', icon: IconStairs },
    ],
  },
  {
    name: 'furniture',
    items: [
      { kind: 'bar', icon: IconGlassFull },
      { kind: 'kitchen', icon: IconChefHat },
      { kind: 'stage', icon: IconMicrophone2 },
      { kind: 'sofa', icon: IconArmchair2 },
      { kind: 'plant', icon: IconPlant2 },
      { kind: 'restroom', icon: IconToiletPaper },
      { kind: 'cashier', icon: IconCashRegister },
    ],
  },
  {
    name: 'marks',
    items: [
      { kind: 'zone', icon: IconLayoutDashboard },
      { kind: 'text', icon: IconTextSize },
    ],
  },
];

/** Adds a door, a wall, furniture, a zone or text to the plan; the new one is picked. */
export const FixtureMenu = ({ editor }: { editor: Editor }) => {
  const { t } = useTranslation('pms');
  const names = useFixtureNames();

  return (
    <DropdownMenu>
      <DropdownMenu.Trigger render={<Button variant="ghost" size="sm" />}>
        <IconPlus />
        {t('add-fixture', 'Room items')}
      </DropdownMenu.Trigger>
      <DropdownMenu.Content align="start">
        {GROUPS.map((group, index) => (
          <DropdownMenu.Group key={group.name}>
            {index > 0 && <DropdownMenu.Separator />}
            {group.items.map(({ kind, icon: KindIcon }) => (
              <DropdownMenu.Item key={kind} onClick={() => editor.addFixture(kind)}>
                <KindIcon />
                {names[kind]}
              </DropdownMenu.Item>
            ))}
          </DropdownMenu.Group>
        ))}
      </DropdownMenu.Content>
    </DropdownMenu>
  );
};
