/** What a sentence's `{{name}}` slots hold. */
export type Values = Record<string, string | number>;

/** The names of a sentence's `{{name}}` slots. */
export type Slots<Text extends string> = Text extends `${string}{{${infer Name}}}${infer Rest}`
  ? Name | Slots<Rest>
  : never;

/** The sentence with its `{{name}}` slots filled in; a slot with no value stays as written. */
export const filled = (words: string, values: Values) =>
  words.replaceAll(/\{\{(\w+)\}\}/g, (whole, name: string) => String(values[name] ?? whole));
