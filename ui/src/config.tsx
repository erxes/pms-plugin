import { IconBedFlat, IconBuilding, IconBuildingSkyscraper } from '@tabler/icons-react';
import type { IUIConfig } from 'erxes-ui';
import { lazy } from 'react';
import { RECORDS } from './lib/records.ts';
import { PLUGIN } from './orpc.ts';

const property = () => import('./properties/PropertyPanel.tsx');
const roomType = () => import('./properties/RoomTypePanel.tsx');

const PropertyTitle = lazy(async () => ({ default: (await property()).PropertyTitle }));
const PropertyActions = lazy(async () => ({ default: (await property()).PropertyActions }));
const PropertyDetail = lazy(async () => ({ default: (await property()).PropertyDetail }));
const PropertyNew = lazy(async () => ({ default: (await property()).PropertyNew }));
const PropertyRoomTypes = lazy(async () => ({ default: (await property()).PropertyRoomTypes }));
const RoomTypeTitle = lazy(async () => ({ default: (await roomType()).RoomTypeTitle }));
const RoomTypeDetail = lazy(async () => ({ default: (await roomType()).RoomTypeDetail }));
const RoomTypeNew = lazy(async () => ({ default: (await roomType()).RoomTypeNew }));

export const CONFIG: IUIConfig = {
  name: PLUGIN,
  path: PLUGIN,
  icon: IconBuildingSkyscraper,
  modules: [{ name: PLUGIN, path: PLUGIN, icon: IconBuildingSkyscraper }],
  recordTypes: [
    {
      contentType: RECORDS.property.type,
      title: 'Property',
      icon: IconBuilding,
      detailPath: RECORDS.property.path,
      Title: PropertyTitle,
      Actions: PropertyActions,
      Detail: PropertyDetail,
      New: PropertyNew,
      tabs: [
        {
          value: 'room-types',
          label: 'Room types',
          icon: IconBedFlat,
          component: PropertyRoomTypes,
        },
      ],
      activity: RECORDS.property.timeline,
    },
    {
      contentType: RECORDS.roomType.type,
      title: 'Room type',
      icon: IconBedFlat,
      detailPath: RECORDS.roomType.path,
      Title: RoomTypeTitle,
      Detail: RoomTypeDetail,
      New: RoomTypeNew,
      activity: RECORDS.roomType.timeline,
    },
  ],
};
