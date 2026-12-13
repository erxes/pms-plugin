import type { pluginOpenApi } from '@erxes/plugin-sdk/openapi';

type ApiDocument = Awaited<ReturnType<typeof pluginOpenApi>>;

type PathItem = NonNullable<NonNullable<ApiDocument['paths']>[string]>;

type Operation = NonNullable<PathItem['post']>;

type Response = NonNullable<Operation['responses']>[string];

const METHODS = ['get', 'put', 'post', 'delete', 'patch'] as const;

/**
 * Every route carries the plugin's whole error map, so each one repeated the same error
 * responses: about 9 of the member document's 10 MB, over the 4 MB core's assistant reads. Each
 * distinct error response is written once in `components.responses` and the routes point to it.
 * Success responses stay inline: they are what the assistant reads as a route's output.
 */
export const withSharedErrors = (doc: ApiDocument): ApiDocument => {
  const names = new Map<string, string>();
  const shared: Record<string, Response> = {};

  const refOf = (status: string, response: Response) => {
    const json = JSON.stringify(response);
    const known = names.get(json);

    if (known) return { $ref: `#/components/responses/${known}` };

    const taken = Object.keys(shared).filter((name) => name.startsWith(`Error${status}`)).length;
    const name = taken === 0 ? `Error${status}` : `Error${status}_${taken + 1}`;

    names.set(json, name);
    shared[name] = response;

    return { $ref: `#/components/responses/${name}` };
  };

  const operationOf = (operation: Operation): Operation => ({
    ...operation,
    responses: Object.fromEntries(
      Object.entries(operation.responses ?? {}).map(([status, response]) => [
        status,
        status.startsWith('2') || '$ref' in response ? response : refOf(status, response),
      ]),
    ),
  });

  const itemOf = (item: PathItem): PathItem => ({
    ...item,
    ...Object.fromEntries(
      METHODS.flatMap((method) => {
        const operation = item[method];

        return operation ? [[method, operationOf(operation)]] : [];
      }),
    ),
  });

  return {
    ...doc,
    paths: Object.fromEntries(
      Object.entries(doc.paths ?? {}).map(([path, item]) => [path, item && itemOf(item)]),
    ),
    components: { ...doc.components, responses: { ...doc.components?.responses, ...shared } },
  };
};
