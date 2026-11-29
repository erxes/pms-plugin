import { afterEach, describe, expect, it, vi } from 'vite-plus/test';
import { ChannelError } from '../adapter.ts';
import { ADAPTERS } from '../adapters.ts';

const channex = ADAPTERS.channex;
const account = { environment: 'sandbox' as const, key: 'key-1' };

const minimal = {
  id: 'rev-1',
  booking_id: 'bk-1',
  status: 'new',
  currency: 'USD',
  inserted_at: '2026-12-01T10:00:00',
};

/** Channex answers the revision with these attributes; returns the URLs asked. */
const served = (attributes: Record<string, unknown>) => {
  const urls: string[] = [];
  vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
    urls.push(input instanceof Request ? input.url : input.toString());
    const data = { attributes };

    return new Response(
      JSON.stringify(
        (input instanceof Request ? input.url : input.toString()).includes('/feed')
          ? { data: [data] }
          : { data },
      ),
    );
  });

  return urls;
};

const read = async (attributes: Record<string, unknown>) => {
  served(attributes);

  return (await channex.revision(account, 'rev-1')).booking;
};

afterEach(() => {
  vi.restoreAllMocks();
});

describe('a Channex booking revision', () => {
  it('reads one with only the required fields as empty', async () => {
    expect(await read(minimal)).toEqual({
      revisionId: 'rev-1',
      externalId: 'bk-1',
      externalPropertyId: null,
      ota: '',
      otaName: '',
      otaReference: '',
      status: 'new',
      revisedAt: '2026-12-01T10:00:00.000Z',
      currency: 'USD',
      amount: 0,
      cancellationFee: 0,
      commission: null,
      prepaid: false,
      guest: { firstName: '', lastName: '', email: '', phone: '', country: '', language: '' },
      rooms: [],
      notes: '',
    });
  });

  it('reads every field it is given', async () => {
    const booking = await read({
      ...minimal,
      property_id: 'p1',
      unique_id: 'BDC-123',
      ota_name: 'Booking.com',
      ota_reservation_code: '123',
      amount: '250.50',
      ota_commission: '25.00',
      payment_collect: 'ota',
      customer: { name: 'Bat', surname: 'Dorj', mail: 'b@x.mn', phone: '99', country: 'MN' },
      services: [
        { type: 'Cancellation Fee', total_price: '10.00' },
        { type: 'Cancellation Fee', total_price: '5.00' },
        { type: 'Breakfast', total_price: '7.00' },
        { type: 'Cancellation Fee' },
      ],
      notes: 'Late arrival',
    });

    expect(booking).toMatchObject({
      externalPropertyId: 'p1',
      ota: 'BDC',
      otaName: 'Booking.com',
      otaReference: '123',
      amount: 25050,
      commission: 2500,
      cancellationFee: 1500,
      prepaid: true,
      guest: {
        firstName: 'Bat',
        lastName: 'Dorj',
        email: 'b@x.mn',
        phone: '99',
        country: 'MN',
        language: '',
      },
      notes: 'Late arrival',
    });
  });

  it('takes only an OTA collection as prepaid', async () => {
    expect((await read({ ...minimal, payment_collect: 'property' })).prepaid).toBe(false);
  });

  it('blanks a contact Channex masked with stars and keeps one that only has some', async () => {
    const { guest } = await read({
      ...minimal,
      customer: { name: '***', surname: 'Do*', mail: '*a', phone: '', country: null },
    });

    expect(guest).toMatchObject({ firstName: '', lastName: 'Do*', email: '*a', phone: '' });
  });

  it.each([
    ['2026-12-01T10:00:00', '2026-12-01T10:00:00.000Z'],
    ['2026-12-01T10:00:00Z', '2026-12-01T10:00:00.000Z'],
    ['2026-12-01T10:00:00.250', '2026-12-01T10:00:00.250Z'],
    ['2026-12-01T18:00:00+08:00', '2026-12-01T10:00:00.000Z'],
    ['2026-12-01T05:00:00-05:00', '2026-12-01T10:00:00.000Z'],
  ])('reads the time %s as %s', async (inserted_at, revisedAt) => {
    expect((await read({ ...minimal, inserted_at })).revisedAt).toBe(revisedAt);
  });

  it('refuses a revision it cannot read', async () => {
    served({ ...minimal, currency: 'US' });
    const error = await channex.revision(account, 'rev-1').catch((caught: unknown) => caught);
    expect(error).toBeInstanceOf(ChannelError);
    expect(error instanceof ChannelError && error.result).toBe('refused');
  });

  it('asks for the revision by its escaped id, and the feed for 100', async () => {
    const urls = served(minimal);
    await channex.revision(account, 'a/b');
    const revisions = await channex.feed(account);
    expect(urls).toEqual([
      'https://staging.channex.io/api/v1/booking_revisions/a%2Fb',
      'https://staging.channex.io/api/v1/booking_revisions/feed?pagination[limit]=100',
    ]);
    expect(revisions.map(({ booking }) => booking.revisionId)).toEqual(['rev-1']);
    expect(revisions[0]?.raw).toEqual(minimal);
  });
});

describe('a Channex booking room', () => {
  const room = {
    checkin_date: '2026-12-01',
    checkout_date: '2026-12-03',
    occupancy: { adults: 2 },
  };

  it('reads one with only the required fields', async () => {
    const { rooms } = await read({ ...minimal, rooms: [room, room] });
    expect(rooms).toEqual(
      [0, 1].map((index) => ({
        externalId: `bk-1:${index}`,
        roomTypeExternalId: null,
        ratePlanExternalId: null,
        checkIn: '2026-12-01',
        checkOut: '2026-12-03',
        adults: 2,
        children: 0,
        nights: [],
        amount: 0,
        guestName: '',
        cancelled: false,
      })),
    );
  });

  it('reads every field it is given, nights in date order', async () => {
    const { rooms } = await read({
      ...minimal,
      rooms: [
        {
          ...room,
          booking_room_id: 'br-1',
          room_type_id: 'rt-1',
          rate_plan_id: 'rp-1',
          occupancy: { adults: 2, children: 1, infants: 1 },
          days: { '2026-12-02': '60.00', '2026-12-01': '50.00' },
          amount: '110.00',
          guests: [{ name: 'Saraa', surname: 'Bold' }, { name: 'Other' }],
          is_cancelled: true,
        },
        { ...room, occupancy: { adults: 1, infants: 2 }, guests: [{ surname: 'Bold' }] },
      ],
    });

    expect(rooms[0]).toMatchObject({
      externalId: 'br-1',
      roomTypeExternalId: 'rt-1',
      ratePlanExternalId: 'rp-1',
      children: 2,
      nights: [
        { date: '2026-12-01', amount: 5000 },
        { date: '2026-12-02', amount: 6000 },
      ],
      amount: 11000,
      guestName: 'Saraa Bold',
      cancelled: true,
    });
    expect(rooms[1]).toMatchObject({ children: 2, guestName: 'Bold' });
  });
});

describe('a Channex webhook', () => {
  it('names a booking revision to fetch', () => {
    const payload = { revision_id: 'rev-9' };
    expect(channex.inbound({ event: 'booking_new', property_id: 'p1', payload })).toEqual({
      kind: 'booking',
      revisionId: 'rev-9',
      externalPropertyId: 'p1',
    });
    expect(channex.inbound({ event: 'booking', payload })).toEqual({
      kind: 'booking',
      revisionId: 'rev-9',
      externalPropertyId: null,
    });
  });

  it('logs any other event, or a booking event without a revision, as a notice', () => {
    expect(
      channex.inbound({ event: 'sync_error', property_id: 'p1', payload: { revision_id: 'r' } }),
    ).toEqual({
      kind: 'notice',
      event: 'sync_error',
      externalPropertyId: 'p1',
      text: '{"revision_id":"r"}',
    });
    expect(channex.inbound({ event: 'booking', payload: { id: 1 } })).toEqual({
      kind: 'notice',
      event: 'booking',
      externalPropertyId: null,
      text: '{"id":1}',
    });
    expect(channex.inbound({ event: 'disconnect_channel' })).toMatchObject({ text: '{}' });
  });

  it('cuts a long notice to 500 characters and ignores a body that is not an event', () => {
    const notice = channex.inbound({ event: 'rate_error', payload: { said: 'x'.repeat(600) } });
    expect(notice?.kind === 'notice' && notice.text.length).toBe(500);
    expect(channex.inbound({ payload: {} })).toBeNull();
    expect(channex.inbound('booking')).toBeNull();
  });
});
