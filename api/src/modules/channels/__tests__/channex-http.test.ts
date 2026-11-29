import { afterEach, describe, expect, it, vi } from 'vite-plus/test';
import { ChannelError } from '../adapter.ts';
import { ADAPTERS } from '../adapters.ts';

const channex = ADAPTERS.channex;
const account = { environment: 'sandbox' as const, key: 'key-1' };
const listed = { data: [{ attributes: { id: 'p1', title: 'Saruul' } }] };

const bodyOf = (body: unknown): unknown => (typeof body === 'string' ? JSON.parse(body) : body);

/** Answers every fetch with the given responses in turn and keeps what was asked. */
const answer = (...responses: (Response | Error)[]) => {
  const calls: { url: string; init: RequestInit | undefined }[] = [];
  vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
    calls.push({ url: input instanceof Request ? input.url : input.toString(), init });
    const next = responses.shift();

    if (next === undefined) throw new Error('no answer left');

    if (next instanceof Error) throw next;

    return next;
  });

  return calls;
};

const json = (body: unknown, status = 200, headers: Record<string, string> = {}) =>
  new Response(JSON.stringify(body), { status, headers });

const failure = async (call: Promise<unknown>) => {
  const error = await call.then(
    () => null,
    (caught: unknown) => caught,
  );

  if (!(error instanceof ChannelError)) throw new Error('expected a ChannelError');

  return {
    message: error.message,
    result: error.result,
    status: error.status,
    retryAfter: error.retryAfter,
  };
};

afterEach(() => {
  vi.restoreAllMocks();
});

describe('a Channex request', () => {
  it('goes to the environment host with the key, as JSON, and follows no redirect', async () => {
    const calls = answer(json(listed), json(listed));
    expect(await channex.properties(account)).toEqual([{ externalId: 'p1', name: 'Saruul' }]);
    await channex.properties({ environment: 'live', key: 'key-2' });

    expect(calls.map(({ url }) => url)).toEqual([
      'https://staging.channex.io/api/v1/properties/options',
      'https://app.channex.io/api/v1/properties/options',
    ]);
    const init = calls[0]?.init;
    expect(init?.method).toBe('GET');
    expect(init?.headers).toEqual({
      accept: 'application/json',
      'content-type': 'application/json',
      'user-api-key': 'key-1',
    });
    expect(init?.body).toBeUndefined();
    expect(init?.redirect).toBe('error');
    expect(init?.signal).toBeInstanceOf(AbortSignal);
  });

  it('sends a body as JSON with its method', async () => {
    const calls = answer(new Response('', { status: 200 }));
    await channex.ack(account, 'r1');
    expect(calls[0]?.url).toBe('https://staging.channex.io/api/v1/booking_revisions/r1/ack');
    expect(calls[0]?.init?.method).toBe('POST');
    expect(calls[0]?.init?.body).toBeUndefined();

    const posted = answer(json({ data: { id: 'p9' } }));
    await channex.createRoomType(account, {
      externalPropertyId: 'p1',
      name: 'Twin',
      rooms: 2,
      maxAdults: 2,
      maxChildren: 1,
      baseOccupancy: 2,
    });
    expect(posted[0]?.init?.method).toBe('POST');
    expect(bodyOf(posted[0]?.init?.body)).toEqual({
      room_type: {
        property_id: 'p1',
        title: 'Twin',
        count_of_rooms: 2,
        occ_adults: 2,
        occ_children: 1,
        occ_infants: 0,
        default_occupancy: 2,
      },
    });
  });
});

describe('a Channex answer that is not ok', () => {
  it.each([
    [401, 'unauthorized'],
    [403, 'unauthorized'],
    [429, 'retry'],
    [500, 'retry'],
    [503, 'retry'],
    [400, 'refused'],
    [404, 'refused'],
    [422, 'refused'],
  ] as const)('%i is %s', async (status, result) => {
    answer(json({}, status));
    expect(await failure(channex.properties(account))).toMatchObject({ result, status });
  });

  it.each([
    [undefined, null],
    ['', null],
    ['0', 0],
    ['30', 30],
    ['1.2', 2],
    ['-1', null],
    ['soon', null],
  ])('reads Retry-After %s as %s seconds', async (header, retryAfter) => {
    answer(json({}, 429, header === undefined ? {} : { 'retry-after': header }));
    expect(await failure(channex.properties(account))).toMatchObject({ retryAfter });
  });

  it('names the call without its query and says the problem', async () => {
    answer(
      json({ errors: { title: 'Bad filter', details: { property_id: ['is invalid'] } } }, 422),
    );
    expect(await failure(channex.products(account, 'p1'))).toEqual({
      message:
        'Channex GET /room_types/options answered 422: Bad filter {"property_id":["is invalid"]}',
      result: 'refused',
      status: 422,
      retryAfter: null,
    });
  });

  it.each([
    [{ errors: { title: 'Not found' } }, 'Not found'],
    [{ errors: { details: { id: 'gone' } } }, '{"id":"gone"}'],
    [{ errors: {} }, ''],
    [{ message: 'odd' }, 'no details'],
  ])('says the problem in %j as "%s"', async (body, said) => {
    answer(json(body, 404));
    expect((await failure(channex.properties(account))).message).toBe(
      `Channex GET /properties/options answered 404: ${said}`,
    );
  });

  it('says a text answer, cut to 300 characters, and an empty one as no details', async () => {
    answer(new Response(`Bad gateway ${'x'.repeat(400)}`, { status: 502 }));
    expect((await failure(channex.properties(account))).message).toBe(
      `Channex GET /properties/options answered 502: Bad gateway ${'x'.repeat(288)}`,
    );
    answer(new Response('', { status: 404 }));
    expect((await failure(channex.properties(account))).message).toBe(
      'Channex GET /properties/options answered 404: no details',
    );
  });

  it('cuts a long problem to 500 characters', async () => {
    answer(json({ errors: { title: 't'.repeat(600) } }, 422));
    expect((await failure(channex.properties(account))).message).toBe(
      `Channex GET /properties/options answered 422: ${'t'.repeat(500)}`,
    );
  });
});

describe('a Channex call that does not finish', () => {
  it('retries when Channex cannot be reached', async () => {
    answer(new Error('connect ECONNREFUSED'));
    expect(await failure(channex.properties(account))).toEqual({
      message: 'Channex GET /properties/options could not be reached: connect ECONNREFUSED',
      result: 'retry',
      status: null,
      retryAfter: null,
    });
  });

  it('says an unknown error when the failure is not an Error', async () => {
    vi.spyOn(globalThis, 'fetch').mockRejectedValue('down');
    expect((await failure(channex.properties(account))).message).toBe(
      'Channex GET /properties/options could not be reached: unknown error',
    );
  });

  it('retries an answer PMS cannot read, keeping its status', async () => {
    answer(json({ data: 'nothing' }));
    expect(await failure(channex.properties(account))).toMatchObject({
      result: 'retry',
      status: 200,
      retryAfter: null,
    });
  });

  it('reads a text answer it cannot parse as a failure to read', async () => {
    answer(new Response('<html>', { status: 200 }));
    const { message, result } = await failure(channex.properties(account));
    expect(result).toBe('retry');
    expect(
      message.startsWith("Channex GET /properties/options gave an answer PMS can't read"),
    ).toBe(true);
  });
});
