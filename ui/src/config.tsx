import { IconBuildingSkyscraper } from '@tabler/icons-react';
import type { IUIConfig } from 'erxes-ui';
import { PLUGIN } from './orpc.ts';

export const CONFIG: IUIConfig = {
  name: PLUGIN,
  path: PLUGIN,
  icon: IconBuildingSkyscraper,
  modules: [{ name: PLUGIN, path: PLUGIN, icon: IconBuildingSkyscraper }],
};
