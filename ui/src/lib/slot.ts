import { IconAlignLeft, IconLanguage } from '@tabler/icons-react';
import type { TRecordSlotProps } from 'erxes-ui';
import { type ComponentType, lazy, type LazyExoticComponent } from 'react';

// Each slot loads when a record or tab first shows it: web loads `./config` for every page.
// The Mongolian text comes with the first of them, so `./config` stays small.
export const slot = <M, P>(
  load: () => Promise<M>,
  pick: (loaded: M) => ComponentType<P>,
): LazyExoticComponent<ComponentType<P>> =>
  lazy(async () => {
    const [loaded, text] = await Promise.all([load(), import('~/i18n/i18n.ts')]);

    text.registerTranslations();

    return { default: pick(loaded) };
  });

/** Core shows a description in its own tab on a full-size record. */
export const descriptionTab = <M>(
  load: () => Promise<M>,
  pick: (loaded: M) => ComponentType<TRecordSlotProps>,
) => ({
  value: 'description',
  label: 'Description',
  icon: IconAlignLeft,
  component: slot(load, pick),
  expandedOnly: true,
});

/** The record's text in Mongolian and English, which the hotel site shows in the guest's language. */
export const translationsTab = <M>(
  load: () => Promise<M>,
  pick: (loaded: M) => ComponentType<TRecordSlotProps>,
) => ({
  value: 'translations',
  label: 'Translations',
  icon: IconLanguage,
  component: slot(load, pick),
});
