import { TRANSLATIONS } from '@pms/api/translations';
import { getI18n } from 'react-i18next';
import mn from './mn.json';

/**
 * Adds the plugin's Mongolian text to the host's i18n instance, under the `pms` namespace.
 * English needs no bundle: the English text is the key, or the `t(key, 'English')` default.
 */
export const registerTranslations = () => {
  getI18n().addResourceBundle('mn', 'pms', { ...TRANSLATIONS.mn, ...mn }, true, true);
};
