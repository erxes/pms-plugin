import {
  IconBarrierBlock,
  IconBed,
  IconBedFlat,
  IconBuilding,
  IconBuildingSkyscraper,
  IconCalendarEvent,
  IconCash,
  IconReceipt,
  IconSettings,
  IconSparkles,
  IconTag,
  IconTags,
  IconTool,
  IconUsers,
} from '@tabler/icons-react';
import type { IUIConfig } from 'erxes-ui';
import { type ComponentType, lazy, type LazyExoticComponent } from 'react';
import { getI18n } from 'react-i18next';
import { folioContacts } from '@/folios/folioRecord.ts';
import { CUSTOMER_TYPE, RECORDS } from '~/lib/records.ts';
import { PLUGIN } from './orpc.ts';
import { reservationContacts } from '@/reservations/reservation.ts';

// Each slot loads when a record or tab first shows it: web loads `./config` for every page.
// The Mongolian text comes with the first of them, so `./config` stays small.
const slot = <M, P>(
  load: () => Promise<M>,
  pick: (loaded: M) => ComponentType<P>,
): LazyExoticComponent<ComponentType<P>> =>
  lazy(async () => {
    const [loaded, text] = await Promise.all([load(), import('~/i18n/i18n.ts')]);

    text.registerTranslations();

    return { default: pick(loaded) };
  });

const property = () => import('@/properties/PropertyPanel.tsx');
const roomType = () => import('@/properties/RoomTypePanel.tsx');
const room = () => import('@/rooms/RoomPanel.tsx');
const task = () => import('@/housekeeping/TaskPanel.tsx');
const order = () => import('@/maintenance/OrderPanel.tsx');
const reservation = () => import('@/reservations/ReservationPanel.tsx');
const reservationTabs = () => import('@/reservations/ReservationTabs.tsx');
const folio = () => import('@/folios/FolioPanel.tsx');
const ratePlan = () => import('@/rates/RatePlanPanel.tsx');

const NAME = { en: 'Property management', mn: 'Зочид буудлын удирдлага' };

for (const [language, name] of Object.entries(NAME)) {
  getI18n()?.addResourceBundle(
    language,
    PLUGIN,
    { Pms: name, 'Property management': name },
    true,
    false,
  );
}

// The config's words, which core shows in the member's language: the English is the key.
getI18n()?.addResourceBundle(
  'mn',
  PLUGIN,
  {
    Blocks: 'Хаалт',
    Charges: 'Төлбөрүүд',
    Folio: 'Фолио',
    Guest: 'Зочин',
    Guests: 'Зочид',
    'Housekeeping task': 'Цэвэрлэгээний даалгавар',
    'Maintenance order': 'Засварын захиалга',
    Payments: 'Төлбөр',
    Prices: 'Үнэ',
    Property: 'Буудал',
    'Rate plan': 'Үнийн төлөвлөгөө',
    Reservation: 'Захиалга',
    Reservations: 'Захиалга',
    Room: 'Өрөө',
    'Room type': 'Өрөөний төрөл',
    'Room types': 'Өрөөний төрөл',
  },
  true,
  false,
);

export const CONFIG: IUIConfig = {
  name: PLUGIN,
  path: PLUGIN,
  icon: IconBuildingSkyscraper,
  modules: [{ name: PLUGIN, path: PLUGIN, icon: IconBuildingSkyscraper }],
  recordTypes: [
    {
      contentType: RECORDS.reservation.type,
      title: 'Reservation',
      icon: IconCalendarEvent,
      detailPath: RECORDS.reservation.path,
      Title: slot(reservation, (loaded) => loaded.ReservationTitle),
      Actions: slot(reservation, (loaded) => loaded.ReservationActions),
      Detail: slot(reservation, (loaded) => loaded.ReservationDetail),
      New: slot(
        () => import('@/reservations/ReservationNew.tsx'),
        (loaded) => loaded.ReservationNew,
      ),
      tabs: [
        {
          value: 'guests',
          label: 'Guests',
          icon: IconUsers,
          component: slot(reservationTabs, (loaded) => loaded.ReservationGuests),
        },
        {
          value: 'folio',
          label: 'Folio',
          icon: IconReceipt,
          component: slot(reservationTabs, (loaded) => loaded.ReservationFolio),
        },
      ],
      contacts: reservationContacts,
      activity: RECORDS.reservation.timeline,
    },
    {
      contentType: RECORDS.folio.type,
      title: 'Folio',
      icon: IconReceipt,
      detailPath: RECORDS.folio.path,
      Title: slot(folio, (loaded) => loaded.FolioTitle),
      Actions: slot(folio, (loaded) => loaded.FolioActions),
      Detail: slot(folio, (loaded) => loaded.FolioDetail),
      tabs: [
        {
          value: 'charges',
          label: 'Charges',
          icon: IconReceipt,
          component: slot(
            () => import('@/folios/FolioCharges.tsx'),
            (loaded) => loaded.FolioCharges,
          ),
        },
        {
          value: 'payments',
          label: 'Payments',
          icon: IconCash,
          component: slot(
            () => import('@/folios/FolioPayments.tsx'),
            (loaded) => loaded.FolioPayments,
          ),
        },
      ],
      contacts: folioContacts,
      activity: RECORDS.folio.timeline,
    },
    {
      contentType: RECORDS.room.type,
      title: 'Room',
      icon: IconBed,
      detailPath: RECORDS.room.path,
      Title: slot(room, (loaded) => loaded.RoomTitle),
      Actions: slot(room, (loaded) => loaded.RoomActions),
      Detail: slot(room, (loaded) => loaded.RoomDetail),
      New: slot(room, (loaded) => loaded.RoomNew),
      tabs: [
        {
          value: 'blocks',
          label: 'Blocks',
          icon: IconBarrierBlock,
          component: slot(room, (loaded) => loaded.RoomBlocks),
        },
      ],
      activity: RECORDS.room.timeline,
    },
    {
      contentType: RECORDS.housekeepingTask.type,
      title: 'Housekeeping task',
      icon: IconSparkles,
      detailPath: RECORDS.housekeepingTask.path,
      Title: slot(task, (loaded) => loaded.TaskTitle),
      Actions: slot(task, (loaded) => loaded.TaskActions),
      Detail: slot(task, (loaded) => loaded.TaskDetail),
      New: slot(
        () => import('@/housekeeping/TaskNew.tsx'),
        (loaded) => loaded.TaskNew,
      ),
      activity: RECORDS.housekeepingTask.timeline,
    },
    {
      contentType: RECORDS.maintenanceOrder.type,
      title: 'Maintenance order',
      icon: IconTool,
      detailPath: RECORDS.maintenanceOrder.path,
      Title: slot(order, (loaded) => loaded.OrderTitle),
      Actions: slot(order, (loaded) => loaded.OrderActions),
      Detail: slot(order, (loaded) => loaded.OrderDetail),
      New: slot(
        () => import('@/maintenance/OrderForm.tsx'),
        (loaded) => loaded.OrderNew,
      ),
      activity: RECORDS.maintenanceOrder.timeline,
    },
    {
      contentType: RECORDS.ratePlan.type,
      title: 'Rate plan',
      icon: IconTag,
      detailPath: RECORDS.ratePlan.path,
      Title: slot(ratePlan, (loaded) => loaded.RatePlanTitle),
      Actions: slot(ratePlan, (loaded) => loaded.RatePlanActions),
      Detail: slot(ratePlan, (loaded) => loaded.RatePlanDetail),
      New: slot(ratePlan, (loaded) => loaded.RatePlanNew),
      tabs: [
        {
          value: 'prices',
          label: 'Prices',
          icon: IconTags,
          component: slot(
            () => import('@/rates/RatePrices.tsx'),
            (loaded) => loaded.RatePlanPrices,
          ),
        },
      ],
      activity: RECORDS.ratePlan.timeline,
    },
    {
      contentType: RECORDS.property.type,
      title: 'Property',
      icon: IconBuilding,
      detailPath: RECORDS.property.path,
      Title: slot(property, (loaded) => loaded.PropertyTitle),
      Actions: slot(property, (loaded) => loaded.PropertyActions),
      Detail: slot(property, (loaded) => loaded.PropertyDetail),
      New: slot(property, (loaded) => loaded.PropertyNew),
      tabs: [
        {
          value: 'room-types',
          label: 'Room types',
          icon: IconBedFlat,
          component: slot(property, (loaded) => loaded.PropertyRoomTypes),
        },
      ],
      activity: RECORDS.property.timeline,
    },
    {
      contentType: RECORDS.roomType.type,
      title: 'Room type',
      icon: IconBedFlat,
      detailPath: RECORDS.roomType.path,
      Title: slot(roomType, (loaded) => loaded.RoomTypeTitle),
      Detail: slot(roomType, (loaded) => loaded.RoomTypeDetail),
      New: slot(roomType, (loaded) => loaded.RoomTypeNew),
      activity: RECORDS.roomType.timeline,
    },
  ],
  settings: [{ path: '/pms/settings', label: 'Property management', icon: IconSettings }],
  recordSections: [
    {
      contentType: CUSTOMER_TYPE,
      title: 'Guest',
      icon: IconUsers,
      component: slot(
        () => import('@/guests/GuestSection.tsx'),
        (loaded) => loaded.GuestSection,
      ),
    },
  ],
  relationTabs: [
    {
      name: 'reservations',
      title: 'Reservations',
      icon: IconCalendarEvent,
      // A reservation is a person's: a company has none.
      hosts: [CUSTOMER_TYPE],
      component: slot(
        () => import('@/reservations/ReservationsTab.tsx'),
        (loaded) => loaded.ReservationsTab,
      ),
    },
  ],
};
