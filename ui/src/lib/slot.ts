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
