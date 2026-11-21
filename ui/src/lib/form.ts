/** A draft's default as its opener passed it, when it is text. */
export const stringOf = (value: unknown) => (typeof value === 'string' ? value : undefined);

export const text = (form: FormData, name: string) => {
  const value = form.get(name);

  return typeof value === 'string' ? value.trim() : '';
};

export const optional = (form: FormData, name: string) => text(form, name) || null;

/**
 * A plain textarea's text as the editor content a description field stores: one paragraph a
 * line. Saved as typed, the editor would read `<b>` or `&` in it as HTML.
 */
export const editorContent = (form: FormData, name: string) => {
  const lines = text(form, name).split('\n');

  if (lines.every((line) => !line.trim())) return '';

  return JSON.stringify(
    lines.map((line, index) => ({
      id: `line-${index}`,
      type: 'paragraph',
      content: [{ type: 'text', text: line, styles: {} }],
    })),
  );
};

export const int = (form: FormData, name: string) => Number.parseInt(text(form, name) || '0', 10);

export const optionalInt = (form: FormData, name: string) => {
  const value = text(form, name);

  return value ? Number.parseInt(value, 10) : null;
};

export const optionalNumber = (form: FormData, name: string) => {
  const value = text(form, name);

  return value ? Number(value) : null;
};

export const checked = (form: FormData, name: string) => form.get(name) === 'on';

export const pick = <T extends string>(options: readonly T[], value: string, fallback: T) =>
  options.find((option) => option === value) ?? fallback;

export const list = (form: FormData, name: string) =>
  text(form, name)
    .split(',')
    .map((item) => item.trim())
    .filter(Boolean);
