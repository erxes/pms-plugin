import { getI18n } from 'react-i18next';
import { PLUGIN } from '~/orpc.ts';

/** The plugin's short name, the same in every language. */
const NAME = 'PMS';

/** The plugin's name and the config's words: the English is the key. */
export const registerConfigWords = () => {
  for (const language of ['en', 'mn']) {
    getI18n()?.addResourceBundle(language, PLUGIN, { Pms: NAME }, true, false);
  }

  // The config's words, which core shows in the member's language: the English is the key.
  getI18n()?.addResourceBundle(
    'mn',
    PLUGIN,
    {
      Blocks: 'Хаалт',
      Charges: 'Төлбөрүүд',
      Check: 'Чек',
      Folio: 'Фолио',
      Guest: 'Зочин',
      Guests: 'Зочид',
      Hours: 'Цагийн хуваарь',
      'Housekeeping task': 'Цэвэрлэгээний даалгавар',
      'Maintenance order': 'Засварын захиалга',
      'Job offer': 'Ажлын байрны зар',
      Applications: 'Анкетууд',
      'Property management': 'Зочид буудлын удирдлага',
      Description: 'Тайлбар',
      Translations: 'Орчуулга',
      'Dish or drink': 'Хоол, ундаа',
      Menu: 'Цэс',
      Orders: 'Захиалга',
      Outlet: 'Ресторан, бар',
      Payments: 'Төлбөр',
      Prices: 'Үнэ',
      Property: 'Буудал',
      'Pricing rule': 'Үнийн дүрэм',
      'Try a price': 'Үнэ турших',
      'Rate plan': 'Үнийн төлөвлөгөө',
      'Rate restriction': 'Борлуулалтын хязгаарлалт',
      Reservation: 'Захиалга',
      Reservations: 'Захиалга',
      Room: 'Өрөө',
      'Room type': 'Өрөөний төрөл',
      Tables: 'Ширээнүүд',
      'Room types': 'Өрөөний төрөл',
      Service: 'Үйлчилгээ',
      'Service order': 'Үйлчилгээний захиалга',
      Services: 'Үйлчилгээ',
      Stay: 'Байрлалт',
    },
    true,
    false,
  );
};
