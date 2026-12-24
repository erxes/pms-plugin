import { createORPCClient } from '@orpc/client';
import { RPCLink } from '@orpc/client/fetch';
import { createTanstackQueryUtils } from '@orpc/tanstack-query';
import type { Client } from '@pms/api';

/** Stands in for `~/orpc.ts`, which needs a browser: a test puts each answer in the cache. */
export const PLUGIN = 'pms';

const client: Client = createORPCClient(new RPCLink({ url: 'http://127.0.0.1:9/rpc' }));

export const orpc = createTanstackQueryUtils(client, { path: [PLUGIN] });
