import {
  IconBarrierBlock,
  IconBed,
  IconBedFlat,
  IconBellRinging,
  IconBuilding,
  IconBuildingSkyscraper,
  IconCalendarEvent,
  IconCash,
  IconChecklist,
  IconReceipt,
  IconSettings,
  IconSparkles,
  IconAdjustmentsDollar,
  IconCalendarDollar,
  IconTag,
  IconTags,
  IconTool,
  IconUsers,
} from '@tabler/icons-react';
import type { IUIConfig } from 'erxes-ui';
import { folioContacts } from '@/folios/records/folioRecord.ts';
import { CUSTOMER_TYPE, RECORDS } from '~/lib/records.ts';
import { registerConfigWords } from './configWords.ts';
import { descriptionTab, slot, translationsTab } from '~/lib/slot.ts';
import { CHANNEL_INTEGRATIONS, CHANNEL_RECORDS } from '@/channels/records/channelRecords.ts';
import { MTO_INTEGRATIONS, MTO_RECORDS } from '@/mto/records/mtoRecords.ts';
import { RESTRICTION_RECORDS } from '@/rates/records/restrictionRecords.ts';
import { SHIFT_RECORDS } from '@/shifts/records/shiftRecords.ts';
import { APPROVAL_RECORDS } from '@/approvals/records/approvalRecords.ts';
import { RESTAURANT_RECORDS } from '@/restaurant/records/restaurantRecords.ts';
import { STAFF_RECORDS } from '@/settings/records/staffRecords.ts';
import { SERVICE_RECORDS } from '@/services/records/serviceRecords.ts';
import { PLUGIN } from './orpc.ts';
import { reservationContacts } from '@/reservations/records/reservationRecord.ts';

const property = () => import('@/properties/components/PropertyPanel.tsx');
const roomType = () => import('@/properties/components/RoomTypePanel.tsx');
const room = () => import('@/rooms/components/RoomPanel.tsx');
const task = () => import('@/housekeeping/components/TaskPanel.tsx');
const order = () => import('@/maintenance/components/OrderPanel.tsx');
const reservation = () => import('@/reservations/components/ReservationPanel.tsx');
const reservationTabs = () => import('@/reservations/components/ReservationTabs.tsx');
const folio = () => import('@/folios/components/FolioPanel.tsx');
const pricingRule = () => import('@/pricing/RulePanel.tsx');
const ratePlan = () => import('@/rates/components/RatePlanPanel.tsx');

registerConfigWords();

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
        () => import('@/reservations/components/booking/ReservationNew.tsx'),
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
        {
          value: 'services',
          label: 'Services',
          icon: IconBellRinging,
          component: slot(
            () => import('@/services/components/orders/ReservationServices.tsx'),
            (loaded) => loaded.ReservationServices,
          ),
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
            () => import('@/folios/components/FolioCharges.tsx'),
            (loaded) => loaded.FolioCharges,
          ),
        },
        {
          value: 'payments',
          label: 'Payments',
          icon: IconCash,
          component: slot(
            () => import('@/folios/components/FolioPayments.tsx'),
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
        () => import('@/housekeeping/components/TaskNew.tsx'),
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
        () => import('@/maintenance/components/OrderForm.tsx'),
        (loaded) => loaded.OrderNew,
      ),
      tabs: [descriptionTab(order, (loaded) => loaded.OrderDescription)],
      activity: RECORDS.maintenanceOrder.timeline,
    },
    {
      contentType: RECORDS.pricingRule.type,
      title: 'Pricing rule',
      icon: IconAdjustmentsDollar,
      detailPath: RECORDS.pricingRule.path,
      Title: slot(pricingRule, (module) => module.RuleTitle),
      Detail: slot(pricingRule, (module) => module.RuleDetail),
      Actions: slot(pricingRule, (module) => module.RuleActions),
      New: slot(pricingRule, (module) => module.RuleNew),
      tabs: [
        {
          value: 'preview',
          label: 'Try a price',
          icon: IconTag,
          component: slot(
            () => import('@/pricing/RulePreview.tsx'),
            (module) => module.RulePreview,
          ),
        },
      ],
    },
    ...SERVICE_RECORDS,
    ...RESTAURANT_RECORDS,
    ...STAFF_RECORDS,
    ...RESTRICTION_RECORDS,
    ...SHIFT_RECORDS,
    ...APPROVAL_RECORDS,
    ...CHANNEL_RECORDS,
    ...MTO_RECORDS,
    {
      contentType: RECORDS.ratePlan.type,
      title: 'Rate plan',
      icon: IconCalendarDollar,
      detailPath: RECORDS.ratePlan.path,
      Title: slot(ratePlan, (loaded) => loaded.RatePlanTitle),
      Actions: slot(ratePlan, (loaded) => loaded.RatePlanActions),
      Detail: slot(ratePlan, (loaded) => loaded.RatePlanDetail),
      New: slot(ratePlan, (loaded) => loaded.RatePlanNew),
      tabs: [
        descriptionTab(ratePlan, (loaded) => loaded.RatePlanDescription),
        translationsTab(ratePlan, (loaded) => loaded.RatePlanTranslationsTab),
        {
          value: 'prices',
          label: 'Prices',
          icon: IconTags,
          component: slot(
            () => import('@/rates/components/RatePrices.tsx'),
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
        descriptionTab(property, (loaded) => loaded.PropertyDescription),
        translationsTab(property, (loaded) => loaded.PropertyTranslationsTab),
        {
          value: 'room-types',
          label: 'Room types',
          icon: IconBedFlat,
          component: slot(property, (loaded) => loaded.PropertyRoomTypes),
        },
        {
          value: 'services',
          label: 'Services',
          icon: IconBellRinging,
          component: slot(
            () => import('@/services/components/menu/PropertyServices.tsx'),
            (loaded) => loaded.PropertyServices,
          ),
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
      Actions: slot(roomType, (loaded) => loaded.RoomTypeActions),
      Detail: slot(roomType, (loaded) => loaded.RoomTypeDetail),
      New: slot(roomType, (loaded) => loaded.RoomTypeNew),
      tabs: [
        descriptionTab(roomType, (loaded) => loaded.RoomTypeDescription),
        translationsTab(roomType, (loaded) => loaded.RoomTypeTranslationsTab),
        {
          value: 'checklist',
          label: 'Cleaning checklist',
          icon: IconChecklist,
          component: slot(roomType, (loaded) => loaded.RoomTypeChecklistTab),
        },
      ],
      activity: RECORDS.roomType.timeline,
    },
  ],
  settings: [{ path: '/pms/settings', label: 'Property management', icon: IconSettings }],
  integrations: [...CHANNEL_INTEGRATIONS, ...MTO_INTEGRATIONS],
  recordSections: [
    {
      contentType: CUSTOMER_TYPE,
      title: 'Guest',
      icon: IconUsers,
      component: slot(
        () => import('@/guests/components/GuestSection.tsx'),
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
        () => import('@/reservations/components/ReservationsTab.tsx'),
        (loaded) => loaded.ReservationsTab,
      ),
    },
  ],
};
