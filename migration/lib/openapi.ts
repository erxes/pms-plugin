/**
 * A plugin's member OpenAPI document: where each operationId lives, and a check of an input
 * against its request schema, so a dry run finds what the API would refuse without calling it.
 */
import { readFileSync } from 'node:fs';
import { z } from 'zod';

type Schema = Record<string, unknown>;

const Doc = z.object({
  paths: z.record(z.string(), z.record(z.string(), z.unknown())),
  components: z
    .object({ schemas: z.record(z.string(), z.unknown()) })
    .partial()
    .optional(),
});

const Operation = z.looseObject({
  operationId: z.string().optional(),
  requestBody: z
    .object({
      content: z.record(z.string(), z.object({ schema: z.unknown() }).partial()),
    })
    .partial()
    .optional(),
});

interface Route {
  method: string;
  path: string;
  schema: Schema | null;
}

export type Spec = {
  routes: Map<string, Route>;
  check: (operationId: string, input: unknown) => string[];
};

const isObject = (value: unknown): value is Schema =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

/** Reads the document from a URL or a local file. */
export const loadSpec = async (source: string): Promise<Spec> => {
  const raw: unknown = /^https?:/.test(source)
    ? await fetch(source).then(async (response) => {
        if (!response.ok) throw new Error(`${source}: ${response.status}`);

        return response.json();
      })
    : JSON.parse(readFileSync(source, 'utf8'));

  const doc = Doc.parse(raw);
  const schemas = doc.components?.schemas ?? {};

  const deref = (schema: unknown): Schema => {
    if (!isObject(schema)) return {};

    const ref = schema.$ref;

    return typeof ref === 'string' ? deref(schemas[ref.split('/').at(-1) ?? '']) : schema;
  };

  const routes = new Map<string, Route>();

  for (const [path, item] of Object.entries(doc.paths)) {
    for (const [method, value] of Object.entries(item)) {
      const operation = Operation.safeParse(value);

      if (!operation.success || !operation.data.operationId) continue;

      const schema = operation.data.requestBody?.content?.['application/json']?.schema;

      routes.set(operation.data.operationId, {
        method: method.toUpperCase(),
        path,
        schema: schema === undefined ? null : deref(schema),
      });
    }
  }

  const problems = (schema: Schema, value: unknown, at: string): string[] => {
    if (Array.isArray(schema.anyOf)) {
      const options = schema.anyOf.map((option) => problems(deref(option), value, at));

      return options.some((found) => found.length === 0) ? [] : (options[0] ?? []);
    }

    if ('const' in schema && value !== schema.const)
      return [`${at}: must be ${String(schema.const)}`];

    if (Array.isArray(schema.enum) && !schema.enum.includes(value))
      return [`${at}: ${JSON.stringify(value)} is not one of ${schema.enum.join(', ')}`];

    switch (schema.type) {
      case 'string': {
        if (typeof value !== 'string') return [`${at}: expected a string`];

        const found: string[] = [];

        if (typeof schema.minLength === 'number' && value.length < schema.minLength)
          found.push(`${at}: shorter than ${schema.minLength}`);

        if (typeof schema.maxLength === 'number' && value.length > schema.maxLength)
          found.push(`${at}: longer than ${schema.maxLength}`);

        if (typeof schema.pattern === 'string' && !new RegExp(schema.pattern, 'u').test(value))
          found.push(`${at}: ${JSON.stringify(value)} does not match ${schema.pattern}`);

        return found;
      }

      case 'integer':
        return Number.isInteger(value) ? [] : [`${at}: expected an integer`];
      case 'number':
        return typeof value === 'number' ? [] : [`${at}: expected a number`];
      case 'boolean':
        return typeof value === 'boolean' ? [] : [`${at}: expected a boolean`];
      case 'null':
        return value === null ? [] : [`${at}: expected null`];
      case 'array': {
        if (!Array.isArray(value)) return [`${at}: expected an array`];

        const found: string[] =
          typeof schema.maxItems === 'number' && value.length > schema.maxItems
            ? [`${at}: more than ${schema.maxItems} items`]
            : [];

        const items = deref(schema.items);

        return [
          ...found,
          ...value.flatMap((item, index) => problems(items, item, `${at}[${index}]`)),
        ];
      }

      case 'object': {
        if (!isObject(value)) return [`${at}: expected an object`];

        const properties = isObject(schema.properties) ? schema.properties : {};
        const required = Array.isArray(schema.required) ? schema.required : [];

        return [
          ...required.flatMap((key) =>
            typeof key === 'string' && value[key] === undefined ? [`${at}.${key}: required`] : [],
          ),
          ...Object.entries(value).flatMap(([key, item]) => {
            if (item === undefined) return [];

            if (!(key in properties)) {
              return schema.additionalProperties === false || isObject(schema.properties)
                ? [`${at}.${key}: not in the API`]
                : [];
            }

            return problems(deref(properties[key]), item, `${at}.${key}`);
          }),
        ];
      }

      default:
        return [];
    }
  };

  const check = (operationId: string, input: unknown) => {
    const route = routes.get(operationId);

    if (!route) return [`${operationId}: not in the API`];

    return route.schema ? problems(route.schema, input, operationId) : [];
  };

  return { routes, check };
};
