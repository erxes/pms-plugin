import {
  IconCalendarEvent,
  IconCategory,
  IconChefHat,
  IconLayoutBoard,
  IconReceipt2,
  IconToolsKitchen2,
} from '@tabler/icons-react';
import type { IUIConfig } from 'erxes-ui';
import { RECORDS } from '~/lib/records.ts';
import { slot, translationsTab } from '~/lib/slot.ts';

const check = () => import('@/restaurant/components/CheckPanel.tsx');
const outlet = () => import('@/restaurant/components/OutletPanel.tsx');
const menuItem = () => import('@/restaurant/components/MenuItemPanel.tsx');
const booking = () => import('@/restaurant/components/bookings/BookingPanel.tsx');
const hall = () => import('@/restaurant/components/floor/HallPanel.tsx');
const category = () => import('@/restaurant/components/menu/CategoryPanel.tsx');

/**
 * A restaurant or bar with its menu, a dish or drink on it, and a table's check at one, as core's
 * record panel opens them.
 */
export const RESTAURANT_RECORDS: NonNullable<IUIConfig['recordTypes']> = [
  {
    contentType: RECORDS.check.type,
    title: 'Check',
    icon: IconReceipt2,
    detailPath: RECORDS.check.path,
    Title: slot(check, (loaded) => loaded.CheckTitle),
    Detail: slot(check, (loaded) => loaded.CheckDetail),
    New: slot(check, (loaded) => loaded.CheckNew),
  },
  {
    contentType: RECORDS.outlet.type,
    title: 'Outlet',
    icon: IconChefHat,
    detailPath: RECORDS.outlet.path,
    Title: slot(outlet, (loaded) => loaded.OutletTitle),
    Detail: slot(outlet, (loaded) => loaded.OutletDetail),
    New: slot(outlet, (loaded) => loaded.OutletNew),
    tabs: [
      {
        value: 'menu',
        label: 'Menu',
        icon: IconToolsKitchen2,
        component: slot(outlet, (loaded) => loaded.OutletMenu),
      },
      {
        value: 'halls',
        label: 'Halls',
        icon: IconLayoutBoard,
        component: slot(outlet, (loaded) => loaded.OutletHalls),
      },
      translationsTab(outlet, (loaded) => loaded.OutletTranslationsTab),
    ],
  },
  {
    contentType: RECORDS.menuItem.type,
    title: 'Dish or drink',
    icon: IconToolsKitchen2,
    detailPath: RECORDS.menuItem.path,
    Title: slot(menuItem, (loaded) => loaded.MenuItemTitle),
    Detail: slot(menuItem, (loaded) => loaded.MenuItemDetail),
    New: slot(menuItem, (loaded) => loaded.MenuItemNew),
    tabs: [translationsTab(menuItem, (loaded) => loaded.MenuItemTranslationsTab)],
  },
  {
    contentType: RECORDS.tableBooking.type,
    title: 'Table booking',
    icon: IconCalendarEvent,
    detailPath: RECORDS.tableBooking.path,
    Title: slot(booking, (loaded) => loaded.BookingTitle),
    Detail: slot(booking, (loaded) => loaded.BookingDetail),
    New: slot(booking, (loaded) => loaded.BookingNew),
  },
  {
    contentType: RECORDS.hall.type,
    title: 'Hall',
    icon: IconLayoutBoard,
    detailPath: RECORDS.hall.path,
    Title: slot(hall, (loaded) => loaded.HallTitle),
    Detail: slot(hall, (loaded) => loaded.HallDetail),
    New: slot(hall, (loaded) => loaded.HallNew),
    tabs: [translationsTab(hall, (loaded) => loaded.HallTranslationsTab)],
  },
  {
    contentType: RECORDS.menuCategory.type,
    title: 'Menu category',
    icon: IconCategory,
    detailPath: RECORDS.menuCategory.path,
    Title: slot(category, (loaded) => loaded.CategoryTitle),
    Detail: slot(category, (loaded) => loaded.CategoryDetail),
    New: slot(category, (loaded) => loaded.CategoryNew),
  },
];
