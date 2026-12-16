// Channex's channel manager API in memory: an account per API key, what the PMS pushed to it, the
// booking revisions it serves and the failures a test asks for. Every other fetch goes through.
import { randomUUID } from 'node:crypto';
import { vi } from 'vite-plus/test';
import { z } from 'zod';

const HOSTS = ['https://staging.channex.io/api/v1', 'https://app.channex.io/api/v1'];

const Availability = z.object({
  property_id: z.string(),
  room_type_id: z.string(),
  date_from: z.string(),
  date_to: z.string(),
  availability: z.number(),
});

const Restriction = z.object({
  property_id: z.string(),
  rate_plan_id: z.string(),
  date_from: z.string(),
  date_to: z.string(),
  rate: z.string().optional(),
  stop_sell: z.boolean().optional(),
  closed_to_arrival: z.boolean().optional(),
  closed_to_departure: z.boolean().optional(),
  min_stay_arrival: z.number().optional(),
  max_stay: z.number().optional(),
});

const Property = z.looseObject({ title: z.string(), currency: z.string() });

const RoomType = z.looseObject({
  property_id: z.string(),
  title: z.string(),
  count_of_rooms: z.number().int().min(1),
});

const RatePlan = z.looseObject({
  property_id: z.string(),
  room_type_id: z.string(),
  title: z.string(),
});

const Webhook = z.looseObject({
  property_id: z.string(),
  callback_url: z.string(),
  headers: z.record(z.string(), z.string()),
});

type Fields = Record<string, unknown>;

export type AvailabilityValue = z.infer<typeof Availability>;

export type RestrictionValue = z.infer<typeof Restriction>;

interface Account {
  requests: string[];
  properties: Map<string, z.infer<typeof Property>>;
  roomTypes: Map<string, z.infer<typeof RoomType>>;
  ratePlans: Map<string, z.infer<typeof RatePlan>>;
  webhooks: z.infer<typeof Webhook>[];
  channels: { propertyId: string; attributes: Fields }[];
  availability: AvailabilityValue[][];
  restrictions: RestrictionValue[][];
  revisions: Map<string, Fields>;
  feed: string[];
  acked: string[];
  failures: { route: string; status: number; retryAfter: number | null }[];
  revoked: boolean;
}

const accounts = new Map<string, Account>();

interface Call {
  account: Account;
  body: unknown;
  query: URLSearchParams;
  id: string;
}

type Answer = { status: number; body: unknown };

const ok = (body: unknown): Answer => ({ status: 200, body });

const failed = (status: number, title: string): Answer => ({
  status,
  body: { errors: { code: status === 401 ? 'unauthorized' : 'failed', title } },
});

const created = <Row>(rows: Map<string, Row>, row: Row) => {
  const id = randomUUID();

  rows.set(id, row);

  return ok({ data: { type: 'item', id, attributes: { id, ...row } } });
};

const optionsOf = (rows: Map<string, Fields & { title: string }>, query: URLSearchParams) => {
  const propertyId = query.get('filter[property_id]');

  return ok({
    data: [...rows]
      .filter(([, row]) => !propertyId || row.property_id === propertyId)
      .map(([id, row]) => ({ type: 'option', attributes: { ...row, id } })),
  });
};

const Arrivals = z.object({ rooms: z.array(z.object({ checkin_date: z.string() })) });

/** A booking's arrival: its first room's check-in. */
const arrivalOf = (revision: Fields) =>
  (Arrivals.safeParse(revision).data?.rooms ?? []).map((room) => room.checkin_date).toSorted()[0] ??
  '';

const ROUTES: Record<string, (call: Call) => Answer> = {
  'GET /properties/options': ({ account, query }) => optionsOf(account.properties, query),
  'POST /properties': ({ account, body }) =>
    created(account.properties, z.object({ property: Property }).parse(body).property),
  'POST /room_types': ({ account, body }) =>
    created(account.roomTypes, z.object({ room_type: RoomType }).parse(body).room_type),
  'POST /rate_plans': ({ account, body }) =>
    created(account.ratePlans, z.object({ rate_plan: RatePlan }).parse(body).rate_plan),
  'GET /room_types/options': ({ account, query }) => optionsOf(account.roomTypes, query),
  'GET /rate_plans/options': ({ account, query }) => optionsOf(account.ratePlans, query),
  'POST /webhooks': ({ account, body }) => {
    account.webhooks.push(z.object({ webhook: Webhook }).parse(body).webhook);

    return ok({ data: { type: 'webhook', id: randomUUID() } });
  },
  'GET /channels': ({ account, query }) =>
    ok({
      data: account.channels
        .filter(({ propertyId }) => propertyId === query.get('filter[property_id]'))
        .map(({ attributes }) => ({ type: 'channel', attributes })),
    }),
  'POST /auth/one_time_token': () => ok({ data: { token: 'one-time-token' } }),
  'POST /availability': ({ account, body }) => {
    account.availability.push(z.object({ values: z.array(Availability) }).parse(body).values);

    return ok({ data: [{ id: randomUUID(), type: 'task' }], meta: { message: 'Success' } });
  },
  'POST /restrictions': ({ account, body }) => {
    account.restrictions.push(z.object({ values: z.array(Restriction) }).parse(body).values);

    return ok({ data: [{ id: randomUUID(), type: 'task' }], meta: { message: 'Success' } });
  },
  'GET /booking_revisions/feed': ({ account }) =>
    ok({
      data: account.feed.map((id) => ({
        type: 'booking_revision',
        attributes: revisionOf(account, id),
      })),
    }),
  'GET /bookings/:id': ({ account, id }) => {
    const row = [...account.revisions.values()].findLast((r) => r.booking_id === id);

    return row
      ? ok({ data: { type: 'booking', attributes: { ...row, id, revision_id: row.id } } })
      : failed(404, 'Not found');
  },
  'GET /bookings': ({ account, query }) => {
    const from = query.get('filter[arrival_date][gte]') ?? '';
    const to = query.get('filter[arrival_date][lte]') ?? '';
    const page = Number(query.get('pagination[page]') ?? '1');
    const limit = Number(query.get('pagination[limit]') ?? '100');
    const newest = new Map<unknown, Fields>();

    for (const revision of account.revisions.values()) newest.set(revision.booking_id, revision);

    const listed = [...newest.values()].filter((revision) => {
      const arrival = arrivalOf(revision);

      return (
        revision.property_id === query.get('filter[property_id]') &&
        arrival >= from &&
        arrival <= to
      );
    });

    return ok({
      data: listed.slice((page - 1) * limit, page * limit).map((revision) => ({
        type: 'booking',
        attributes: { ...revision, id: revision.booking_id, revision_id: revision.id },
      })),
    });
  },
  'GET /booking_revisions/:id': ({ account, id }) =>
    account.revisions.has(id)
      ? ok({ data: { type: 'booking_revision', attributes: revisionOf(account, id) } })
      : failed(404, 'Resource Not Found'),
  'POST /booking_revisions/:id/ack': ({ account, id }) => {
    account.feed = account.feed.filter((waiting) => waiting !== id);
    account.acked.push(id);

    return ok({ meta: { message: 'Success' } });
  },
};

const revisionOf = (account: Account, id: string) => account.revisions.get(id) ?? {};

/** The route a request takes, with a booking revision's id taken out of its path. */
const routeOf = (method: string, path: string) => {
  const exact = `${method} ${path}`;

  if (ROUTES[exact]) return { route: exact, id: '' };

  if (path.startsWith('/bookings/'))
    return { route: method + ' /bookings/:id', id: decodeURIComponent(path.slice(10)) };
  const revision = /^\/booking_revisions\/([^/]+)(\/ack)?$/.exec(path);

  return revision
    ? { route: `${method} /booking_revisions/:id${revision[2] ?? ''}`, id: revision[1] ?? '' }
    : { route: exact, id: '' };
};

const answer = (
  target: string,
  init: RequestInit | undefined,
): Answer & { headers: Record<string, string> } => {
  const url = new URL(target, 'https://channex.test');
  const account = accounts.get(new Headers(init?.headers).get('user-api-key') ?? '');

  if (!account || account.revoked) return { ...failed(401, 'Unauthorized'), headers: {} };

  const { route, id } = routeOf(init?.method ?? 'GET', url.pathname);
  account.requests.push(route);
  const failure = account.failures.find((planned) => planned.route === route);

  if (failure) {
    account.failures = account.failures.filter((planned) => planned !== failure);

    return {
      ...failed(failure.status, `Failed with ${failure.status}`),
      headers: failure.retryAfter === null ? {} : { 'retry-after': String(failure.retryAfter) },
    };
  }

  const handle = ROUTES[route];

  if (!handle) return { ...failed(404, 'Not Found'), headers: {} };

  const body: unknown = typeof init?.body === 'string' ? JSON.parse(init.body) : null;

  return { ...handle({ account, body, query: url.searchParams, id }), headers: {} };
};

let installed = false;

/** Answers the test file's calls to Channex's hosts from memory; every other fetch goes through. */
export const fakeChannex = () => {
  if (installed) return;
  installed = true;

  const passThrough = globalThis.fetch;

  vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
    const url = input instanceof Request ? input.url : input.toString();
    const host = HOSTS.find((prefix) => url.startsWith(`${prefix}/`));

    if (!host) return passThrough(input, init);

    const { status, body, headers } = answer(url.slice(host.length), init);

    return Response.json(body, { status, headers });
  });
};

const accountOf = (key: string) => {
  const account = accounts.get(key);

  if (!account) throw new Error(`no Channex account has the key ${key}`);

  return account;
};

/** A new Channex account; its API key. */
export const channexAccount = () => {
  const key = `chx-${randomUUID()}`;

  accounts.set(key, {
    requests: [],
    properties: new Map(),
    roomTypes: new Map(),
    ratePlans: new Map(),
    webhooks: [],
    channels: [],
    availability: [],
    restrictions: [],
    revisions: new Map(),
    feed: [],
    acked: [],
    failures: [],
    revoked: false,
  });

  return key;
};

/** What the account holds: its properties, room types, rate plans, webhooks, pushes and acks. */
export const channexOf = (key: string): Readonly<Account> => accountOf(key);

/** A property made in Channex itself, with one room type and one rate plan; their ids. */
export const channexProperty = (key: string, title: string) => {
  const account = accountOf(key);
  const propertyId = randomUUID();
  const roomTypeId = randomUUID();
  const ratePlanId = randomUUID();

  account.properties.set(propertyId, { title, currency: 'MNT' });
  account.roomTypes.set(roomTypeId, {
    property_id: propertyId,
    title: `${title} double`,
    count_of_rooms: 2,
  });
  account.ratePlans.set(ratePlanId, {
    property_id: propertyId,
    room_type_id: roomTypeId,
    title: `${title} flexible`,
  });

  return { propertyId, roomTypeId, ratePlanId };
};

/** An OTA the property is sold on, as set up in Channex's own screens; `active` false when paused. */
export const channexChannel = (
  key: string,
  propertyId: string,
  channel: string,
  active: boolean,
) => {
  accountOf(key).channels.push({
    propertyId,
    attributes: { channel, title: channel, is_active: active },
  });
};

/** Answers the next call to `route` ("POST /availability") with `status`, and Retry-After if given. */
export const failChannex = (key: string, route: string, status: number, retryAfter?: number) => {
  accountOf(key).failures.push({ route, status, retryAfter: retryAfter ?? null });
};

/** Channex stops taking the key, as when it is revoked in its settings. */
export const revokeChannexKey = (key: string) => {
  accountOf(key).revoked = true;
};

/** Channex stores a booking revision and lists it in the feed until it is acknowledged. */
export const channexRevision = (key: string, attributes: Fields & { id: string }) => {
  const account = accountOf(key);

  account.revisions.set(attributes.id, attributes);
  account.feed.push(attributes.id);
};
