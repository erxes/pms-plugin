/** A draft's default as its opener passed it, when it is text. */
export const stringOf = (value: unknown) => (typeof value === 'string' ? value : undefined);

export const text = (form: FormData, name: string) => {
  const value = form.get(name);

  return typeof value === 'string' ? value.trim() : '';
};

export const optional = (form: FormData, name: string) => text(form, name) || null;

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

export const list = (form: FormData, name: string) =>
  text(form, name)
    .split(',')
    .map((item) => item.trim())
    .filter(Boolean);
