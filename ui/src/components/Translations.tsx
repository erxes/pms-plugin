import { LANGUAGES, type Language } from '@pms/api/languages';
import { PanelSection } from 'erxes-ui';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { z } from 'zod';
import { PanelForm, RowInput, RowTextarea } from '~/components/Panel.tsx';
import { FIELD_ICONS } from '~/lib/fieldIcons.ts';
import { list, text } from '~/lib/form.ts';

/** A field of a record that staff can type in each language. */
export type TranslatedField =
  | 'name'
  | 'description'
  | 'policies'
  | 'bedConfiguration'
  | 'amenities';

type Stored = Partial<Record<Language, Record<string, string | string[] | undefined>>>;

const LONG = new Set<TranslatedField>(['description', 'policies']);

const shown = (value: string | string[] | undefined) =>
  Array.isArray(value) ? value.join(', ') : (value ?? '');

/**
 * A record's text in Mongolian and English, for the hotel site to show in the guest's
 * language. A field left empty shows the text the record was saved with.
 */
export const Translations = <T extends Stored>({
  value,
  fields,
  schema,
  save,
  pending,
  error,
}: {
  value: Stored;
  fields: TranslatedField[];
  schema: z.ZodType<T>;
  save?: (translations: T, onSuccess: () => void) => void;
  pending: boolean;
  error: unknown;
}) => {
  const { t } = useTranslation('pms');
  const [invalid, setInvalid] = useState<unknown>(null);

  const rows = {
    name: { label: t('Name'), icon: FIELD_ICONS.name },
    description: { label: t('Description'), icon: FIELD_ICONS.description },
    policies: { label: t('Policies'), icon: FIELD_ICONS.note },
    bedConfiguration: { label: t('Beds'), icon: FIELD_ICONS.room },
    amenities: { label: t('Amenities'), icon: FIELD_ICONS.amenities },
  } satisfies Record<TranslatedField, unknown>;

  const titles: Record<Language, string> = { mn: t('In Mongolian'), en: t('In English') };

  const read = (form: FormData) => {
    const typed: Record<string, Record<string, string | string[]>> = {};

    for (const language of LANGUAGES) {
      const texts: Record<string, string | string[]> = {};

      for (const field of fields) {
        const name = `${language}.${field}`;
        const entered = field === 'amenities' ? list(form, name) : text(form, name);

        if (entered.length) texts[field] = entered;
      }

      if (Object.keys(texts).length) typed[language] = texts;
    }

    return schema.safeParse(typed);
  };

  return (
    <PanelForm
      readOnly={!save}
      pending={pending}
      error={invalid ?? error}
      next={t('An empty field shows the text the record was saved with.')}
      save={(form) => {
        const parsed = read(form);

        setInvalid(parsed.error ?? null);

        if (parsed.success) save?.(parsed.data, () => setInvalid(null));
      }}
    >
      {LANGUAGES.map((language) => (
        <PanelSection key={language} nested title={titles[language]}>
          {fields.map((field) => {
            const props = {
              ...rows[field],
              name: `${language}.${field}`,
              defaultValue: shown(value[language]?.[field]),
            };

            if (LONG.has(field)) return <RowTextarea key={field} maxLength={5000} {...props} />;

            return field === 'amenities' ? (
              <RowInput key={field} hint={t('comma-separated')} {...props} />
            ) : (
              <RowInput key={field} maxLength={200} {...props} />
            );
          })}
        </PanelSection>
      ))}
    </PanelForm>
  );
};
