type Values = Record<string, unknown>;

const t = (key: string, text?: string | Values, values?: Values) => {
  const said = typeof text === 'string' ? text : key;
  const facts = typeof text === 'object' ? text : (values ?? {});

  return said.replaceAll(/\{\{(\w+)\}\}/g, (_, name: string) => String(facts[name]));
};

/** Stands in for `react-i18next`, which core sets up in the browser: the English text is said. */
export const useTranslation = () => ({ t, i18n: { language: 'en' } });
