import type { NOTICE_TEXTS } from '#/manifest/translations.ts';

/** A notification's English text: every one has its Mongolian in `translations.ts`. */
export type NoticeText = keyof typeof NOTICE_TEXTS;

export type Values = Record<string, string | number>;

const filled = (words: string, values: Values) =>
  words.replace(/\{\{(\w+)\}\}/g, (whole, name: string) => String(values[name] ?? whole));

/**
 * A title (and a body, when it has words) in English, with `text` for core to say the same in
 * the member's language. A body made of facts alone (names, dates, sums) needs no `text`.
 */
export const said = (title: NoticeText, values: Values, body?: NoticeText) => ({
  title: filled(title, values),
  ...(body ? { body: filled(body, values) } : {}),
  text: { title, ...(body ? { body } : {}), values },
});

export type Said = ReturnType<typeof said>;
