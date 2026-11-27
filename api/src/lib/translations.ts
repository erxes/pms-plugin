import { z } from 'zod';
import { Labels, Short, Text } from './validation.ts';

/** The languages staff can translate a record's text into, besides the text they typed. */
export const LANGUAGES = ['mn', 'en'] as const;

export const Language = z.enum(LANGUAGES);

export type Language = z.infer<typeof Language>;

/** A record's text in each language, by the same field names as its columns. */
const translationsOf = <Fields extends Record<string, z.ZodType>>(fields: Fields) =>
  z.partialRecord(Language, z.object(fields).partial());

export const PropertyTranslations = translationsOf({
  name: Short,
  description: Text,
  policies: Text,
});

export const RoomTypeTranslations = translationsOf({
  name: Short,
  description: Text,
  bedConfiguration: Short,
  amenities: Labels,
});

/** A rate plan's, a service's or a dish's name and description. */
export const DescribedTranslations = translationsOf({ name: Short, description: Text });

/** An outlet's or a hall's name. */
export const NamedTranslations = translationsOf({ name: Short });

export type PropertyTexts = z.infer<typeof PropertyTranslations>;

export type RoomTypeTexts = z.infer<typeof RoomTypeTranslations>;

export type DescribedTexts = z.infer<typeof DescribedTranslations>;

export type NamedTexts = z.infer<typeof NamedTranslations>;

type Texts = Partial<Record<Language, Record<string, string | string[] | undefined>>>;

/** The language a caller asked for, when staff can translate into it. */
export const languageOf = (lang: string | undefined): Language | undefined =>
  Language.safeParse(lang?.toLowerCase()).data;

const filled = (value: string | string[] | undefined) =>
  typeof value === 'string' ? value !== '' : value !== undefined && value.length > 0;

/** The record with each text staff translated into `language` in place of its own. */
export const inLanguage = <Row extends { translations: Texts }>(
  row: Row,
  language: Language | undefined,
): Row => {
  const texts = language ? row.translations[language] : undefined;

  if (!texts) return row;

  return {
    ...row,
    ...Object.fromEntries(Object.entries(texts).filter(([, value]) => filled(value))),
  };
};

/** The portal's `lang` query parameter. */
export const InLanguage = z.object({
  lang: z
    .string()
    .trim()
    .max(35)
    .optional()
    .describe(
      'Two-letter language of the text, `mn` or `en`. Text staff did not translate into it, and any other language, comes as they typed it.',
    ),
});
