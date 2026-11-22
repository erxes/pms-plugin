import { getI18n } from 'react-i18next';
import { PLUGIN } from '~/orpc.ts';

const NAME = { en: 'Property management', mn: 'Зочид буудлын удирдлага' };

/** The plugin's name and the config's words: the English is the key. */
export const registerConfigWords = () => {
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
      Hours: 'Цагийн хуваарь',
      'Housekeeping task': 'Цэвэрлэгээний даалгавар',
      'Maintenance order': 'Засварын захиалга',
      Description: 'Тайлбар',
      Orders: 'Захиалга',
      Payments: 'Төлбөр',
      Prices: 'Үнэ',
      Property: 'Буудал',
      'Rate plan': 'Үнийн төлөвлөгөө',
      Reservation: 'Захиалга',
      Reservations: 'Захиалга',
      Room: 'Өрөө',
      'Room type': 'Өрөөний төрөл',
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
