import { afterEach, describe, expect, it, vi } from 'vite-plus/test';
import { ADAPTERS } from '../adapters.ts';

const channex = ADAPTERS.channex;
const account = { environment: 'sandbox' as const, key: 'key-1' };
const HOST = 'https://staging.channex.io/api/v1';

/** Answers every fetch with these bodies in turn; returns what was asked, bodies parsed. */
const answer = (...bodies: unknown[]) => {
  const calls: { url: string; method: string | undefined; body: unknown }[] = [];
  vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
    const sent = init?.body;
    calls.push({
      url: input instanceof Request ? input.url : input.toString(),
      method: init?.method,
      body: typeof sent === 'string' ? JSON.parse(sent) : undefined,
    });

    return new Response(JSON.stringify(bodies.shift() ?? {}));
  });

  return calls;
};

const created = { data: { id: 'new-1' } };

const facts = {
  name: 'Saruul',
  type: 'guesthouse' as const,
  currency: 'MNT',
  timezone: 'Asia/Ulaanbaatar',
  email: ' desk@saruul.mn ',
  phone: '',
  address: '   ',
  city: 'Ulaanbaatar',
  region: 'UB',
  postalCode: '14200',
  country: 'MN',
  latitude: 47.9184676,
  longitude: 0,
};

afterEach(() => {
  vi.restoreAllMocks();
});

describe('creating a Channex property', () => {
  it('sends its facts, blanks left out, and settings that leave availability to PMS', async () => {
    const calls = answer(created);
    expect(await channex.createProperty(account, facts)).toBe('new-1');
    expect(calls[0]?.url).toBe(`${HOST}/properties`);
    expect(calls[0]?.method).toBe('POST');
    expect(calls[0]?.body).toEqual({
      property: {
        title: 'Saruul',
        currency: 'MNT',
        timezone: 'Asia/Ulaanbaatar',
        property_type: 'guest_house',
        email: 'desk@saruul.mn',
        city: 'Ulaanbaatar',
        state: 'UB',
        zip_code: '14200',
        country: 'MN',
        latitude: '47.918468',
        longitude: '0.000000',
        settings: {
          allow_availability_autoupdate_on_modification: false,
          allow_availability_autoupdate_on_cancellation: false,
          min_stay_type: 'arrival',
          state_length: 500,
        },
      },
    });
  });

  it.each(['mn', 'MNG', ''])('leaves out the country %j that is not a code', async (country) => {
    const calls = answer(created);
    await channex.createProperty(account, { ...facts, country, latitude: null, longitude: null });
    expect(calls[0]?.body).not.toHaveProperty('property.country');
    expect(calls[0]?.body).not.toHaveProperty('property.latitude');
    expect(calls[0]?.body).not.toHaveProperty('property.longitude');
  });

  it('sells a rate plan per room at a manual rate for its occupancy', async () => {
    const calls = answer(created);
    await channex.createRatePlan(account, {
      name: 'Standard',
      externalPropertyId: 'p1',
      externalRoomTypeId: 'rt-1',
      currency: 'MNT',
      occupancy: 2,
    });
    expect(calls[0]?.url).toBe(`${HOST}/rate_plans`);
    expect(calls[0]?.body).toEqual({
      rate_plan: {
        title: 'Standard',
        property_id: 'p1',
        room_type_id: 'rt-1',
        currency: 'MNT',
        sell_mode: 'per_room',
        rate_mode: 'manual',
        options: [{ occupancy: 2, is_primary: true }],
      },
    });
  });
});

const option = (id: string, extra: Record<string, string> = {}) => ({
  attributes: { id, title: `T ${id}`, ...extra },
});

describe("a Channex property's products and channels", () => {
  it("lists the property's room types and rate plans, not another's", async () => {
    const calls = answer(
      { data: [option('rt-1', { property_id: 'p 1' }), option('rt-2', { property_id: 'p2' })] },
      {
        data: [
          option('rp-1', { property_id: 'p 1', room_type_id: 'rt-1' }),
          option('rp-2'),
          option('rp-3', { property_id: 'p2', room_type_id: 'rt-2' }),
        ],
      },
    );

    expect(await channex.products(account, 'p 1')).toEqual({
      roomTypes: [{ externalId: 'rt-1', name: 'T rt-1' }],
      ratePlans: [
        { externalId: 'rp-1', name: 'T rp-1', roomTypeExternalId: 'rt-1' },
        { externalId: 'rp-2', name: 'T rp-2', roomTypeExternalId: null },
      ],
    });
    expect(calls.map(({ url }) => url)).toEqual([
      `${HOST}/room_types/options?filter[property_id]=p%201`,
      `${HOST}/rate_plans/options?filter[property_id]=p%201`,
    ]);
  });

  it("lists the property's channels", async () => {
    const calls = answer({
      data: [{ attributes: { channel: 'BookingCom', title: 'Booking.com', is_active: true } }],
    });

    expect(await channex.channels(account, 'p1')).toEqual([
      { code: 'BookingCom', name: 'Booking.com', active: true },
    ]);
    expect(calls[0]?.url).toBe(`${HOST}/channels?filter[property_id]=p1`);
  });

  it('subscribes an active webhook that sends the data and the secret', async () => {
    const calls = answer(created);
    const hook = { externalPropertyId: 'p1', url: 'https://pms/hook', secret: 's3' };
    expect(await channex.subscribe(account, hook)).toBe('new-1');
    expect(calls[0]?.body).toEqual({
      webhook: {
        property_id: 'p1',
        callback_url: 'https://pms/hook',
        event_mask: 'booking;sync_error;rate_error;disconnect_channel',
        is_active: true,
        send_data: true,
        headers: { 'x-pms-secret': 's3' },
      },
    });
  });

  it('opens the channel screen with a one-time token', async () => {
    const calls = answer({ data: { token: 'tok' } });

    const url = await channex.channelScreen(account, {
      externalPropertyId: 'p1',
      username: 'owner@saruul.mn',
      language: 'mn',
    });

    expect(calls[0]?.url).toBe(`${HOST}/auth/one_time_token`);
    expect(calls[0]?.body).toEqual({
      one_time_token: { property_id: 'p1', username: 'owner@saruul.mn' },
    });
    expect(url).toBe(
      'https://staging.channex.io/auth/exchange?oauth_session_key=tok&app_mode=headless&redirect_to=%2Fchannels&property_id=p1&lng=mn',
    );
  });
});

describe('pushing to Channex', () => {
  const rate = {
    externalId: 'rp-1',
    from: '2026-12-01',
    to: '2026-12-03',
    rate: 120000,
    stopSell: false,
    closedToArrival: true,
    closedToDeparture: false,
    minStay: 0,
    maxStay: null,
  };

  it('sends nothing for no runs', async () => {
    const calls = answer();
    expect(await channex.pushAvailability(account, 'p1', [])).toEqual({
      taskId: null,
      refusals: [],
    });
    expect(await channex.pushRates(account, 'p1', 'MNT', [])).toEqual({
      taskId: null,
      refusals: [],
    });
    expect(calls).toEqual([]);
  });

  it('sends rates, closing a run with no rate', async () => {
    const calls = answer();
    await channex.pushRates(account, 'p1', 'USD', [
      rate,
      { ...rate, rate: null, minStay: 3, maxStay: 7 },
    ]);
    expect(calls[0]?.url).toBe(`${HOST}/restrictions`);
    expect(calls[0]?.body).toEqual({
      values: [
        {
          property_id: 'p1',
          rate_plan_id: 'rp-1',
          date_from: '2026-12-01',
          date_to: '2026-12-03',
          rate: '1200.00',
          stop_sell: false,
          closed_to_arrival: true,
          closed_to_departure: false,
          min_stay_arrival: 1,
          max_stay: 0,
        },
        {
          property_id: 'p1',
          rate_plan_id: 'rp-1',
          date_from: '2026-12-01',
          date_to: '2026-12-03',
          stop_sell: true,
          closed_to_arrival: true,
          closed_to_departure: false,
          min_stay_arrival: 3,
          max_stay: 7,
        },
      ],
    });
  });

  it('sends only the fields a run carries', async () => {
    const calls = answer();
    await channex.pushRates(account, 'p1', 'USD', [
      { externalId: 'rp-1', from: '2026-12-01', to: '2026-12-03', minStay: 3 },
      { externalId: 'rp-1', from: '2026-12-05', to: '2026-12-05', rate: 9900 },
      { externalId: 'rp-1', from: '2026-12-07', to: '2026-12-08', rate: null },
    ]);
    expect(calls[0]?.body).toEqual({
      values: [
        {
          property_id: 'p1',
          rate_plan_id: 'rp-1',
          date_from: '2026-12-01',
          date_to: '2026-12-03',
          min_stay_arrival: 3,
        },
        {
          property_id: 'p1',
          rate_plan_id: 'rp-1',
          date_from: '2026-12-05',
          date_to: '2026-12-05',
          rate: '99.00',
        },
        {
          property_id: 'p1',
          rate_plan_id: 'rp-1',
          date_from: '2026-12-07',
          date_to: '2026-12-08',
          stop_sell: true,
        },
      ],
    });
  });

  it('returns the dates Channex refused, from its warnings', async () => {
    answer({
      meta: {
        warnings: [
          { rate_plan_id: 'rp-1', date_from: '2026-12-01', date_to: '2026-12-02', warning: 'low' },
          { room_type_id: 'rt-1', date: '2026-12-05', warning: { rate: ['too high'] } },
          { warning: null },
          { warning: 'w'.repeat(400) },
        ],
      },
    });

    const { refusals } = await channex.pushAvailability(account, 'p1', [
      { externalId: 'rt-1', from: '2026-12-01', to: '2026-12-09', available: 2 },
    ]);

    expect(refusals.slice(0, 3)).toEqual([
      { externalId: 'rp-1', from: '2026-12-01', to: '2026-12-02', reason: '"low"' },
      { externalId: 'rt-1', from: '2026-12-05', to: '2026-12-05', reason: '{"rate":["too high"]}' },
      { externalId: '', from: '', to: '', reason: '"refused"' },
    ]);
    expect(refusals[3]?.reason).toBe(`"${'w'.repeat(299)}`);
  });

  it('returns the task Channex made for the call', async () => {
    answer({ data: [{ id: 'task-1', type: 'task' }], meta: { message: 'Success' } });

    await expect(channex.pushRates(account, 'p1', 'USD', [rate])).resolves.toEqual({
      taskId: 'task-1',
      refusals: [],
    });
  });

  it('returns no refusals when Channex warns of none', async () => {
    const calls = answer({ meta: null }, { meta: { warnings: null } });
    const run = { externalId: 'rt-1', from: '2026-12-01', to: '2026-12-02', available: 0 };
    expect(await channex.pushAvailability(account, 'p1', [run])).toEqual({
      taskId: null,
      refusals: [],
    });
    expect(await channex.pushRates(account, 'p1', 'USD', [rate])).toEqual({
      taskId: null,
      refusals: [],
    });
    expect(calls[0]?.body).toEqual({
      values: [
        {
          property_id: 'p1',
          room_type_id: 'rt-1',
          date_from: '2026-12-01',
          date_to: '2026-12-02',
          availability: 0,
        },
      ],
    });
  });
});
