import { z } from 'zod';
import {
  type Account,
  type Channel,
  HORIZON_DAYS,
  type Hook,
  type Listed,
  type Products,
  type PropertyFacts,
  type RatePlanFacts,
  type RoomTypeFacts,
  type Screen,
  SECRET_HEADER,
} from '../adapter.ts';
import { hostOf, send } from './http.ts';

const EVENTS = ['booking', 'sync_error', 'rate_error', 'disconnect_channel'].join(';');

const TYPES = {
  hotel: 'hotel',
  resort: 'resort',
  camp: 'camping',
  apartment: 'apartment',
  serviced_apartment: 'apart_hotel',
  guesthouse: 'guest_house',
  other: 'hotel',
} satisfies Record<PropertyFacts['type'], string>;

const Created = z.object({ data: z.object({ id: z.string() }) });

const Option = z.object({
  attributes: z.object({
    id: z.string(),
    title: z.string(),
    property_id: z.string().nullish(),
    room_type_id: z.string().nullish(),
  }),
});

const Options = z.object({ data: z.array(Option) });

const Channels = z.object({
  data: z.array(
    z.object({
      attributes: z.object({ channel: z.string(), title: z.string(), is_active: z.boolean() }),
    }),
  ),
});

const Token = z.object({ data: z.object({ token: z.string() }) });

const given = (value: string) => value.trim() || undefined;

const coordinate = (value: number | null) => (value === null ? undefined : value.toFixed(6));

export const properties = async (account: Account): Promise<Listed[]> => {
  const answer = await send(account, '/properties/options', Options);

  return answer.data.map(({ attributes }) => ({
    externalId: attributes.id,
    name: attributes.title,
  }));
};

export const createProperty = async (account: Account, facts: PropertyFacts) => {
  const answer = await send(account, '/properties', Created, {
    method: 'POST',
    body: {
      property: {
        title: facts.name,
        currency: facts.currency,
        timezone: facts.timezone,
        property_type: TYPES[facts.type],
        email: given(facts.email),
        phone: given(facts.phone),
        address: given(facts.address),
        city: given(facts.city),
        state: given(facts.region),
        zip_code: given(facts.postalCode),
        country: /^[A-Z]{2}$/.test(facts.country) ? facts.country : undefined,
        latitude: coordinate(facts.latitude),
        longitude: coordinate(facts.longitude),
        settings: {
          allow_availability_autoupdate_on_modification: false,
          allow_availability_autoupdate_on_cancellation: false,
          min_stay_type: 'arrival',
          state_length: HORIZON_DAYS,
        },
      },
    },
  });

  return answer.data.id;
};

export const createRoomType = async (account: Account, facts: RoomTypeFacts) => {
  const answer = await send(account, '/room_types', Created, {
    method: 'POST',
    body: {
      room_type: {
        property_id: facts.externalPropertyId,
        title: facts.name,
        count_of_rooms: facts.rooms,
        occ_adults: facts.maxAdults,
        occ_children: facts.maxChildren,
        occ_infants: 0,
        default_occupancy: facts.baseOccupancy,
      },
    },
  });

  return answer.data.id;
};

export const createRatePlan = async (account: Account, facts: RatePlanFacts) => {
  const answer = await send(account, '/rate_plans', Created, {
    method: 'POST',
    body: {
      rate_plan: {
        title: facts.name,
        property_id: facts.externalPropertyId,
        room_type_id: facts.externalRoomTypeId,
        currency: facts.currency,
        sell_mode: 'per_room',
        rate_mode: 'manual',
        options: [{ occupancy: facts.occupancy, is_primary: true }],
      },
    },
  });

  return answer.data.id;
};

export const products = async (account: Account, externalPropertyId: string): Promise<Products> => {
  const filter = `?filter[property_id]=${encodeURIComponent(externalPropertyId)}`;
  const roomTypes = await send(account, `/room_types/options${filter}`, Options);
  const ratePlans = await send(account, `/rate_plans/options${filter}`, Options);

  const ours = (option: z.infer<typeof Option>) =>
    !option.attributes.property_id || option.attributes.property_id === externalPropertyId;

  return {
    roomTypes: roomTypes.data
      .filter(ours)
      .map(({ attributes }) => ({ externalId: attributes.id, name: attributes.title })),
    ratePlans: ratePlans.data.filter(ours).map(({ attributes }) => ({
      externalId: attributes.id,
      name: attributes.title,
      roomTypeExternalId: attributes.room_type_id ?? null,
    })),
  };
};

export const subscribe = async (account: Account, hook: Hook) => {
  const answer = await send(account, '/webhooks', Created, {
    method: 'POST',
    body: {
      webhook: {
        property_id: hook.externalPropertyId,
        callback_url: hook.url,
        event_mask: EVENTS,
        is_active: true,
        send_data: true,
        headers: { [SECRET_HEADER]: hook.secret },
      },
    },
  });

  return answer.data.id;
};

export const channels = async (
  account: Account,
  externalPropertyId: string,
): Promise<Channel[]> => {
  const filter = `?filter[property_id]=${encodeURIComponent(externalPropertyId)}`;
  const answer = await send(account, `/channels${filter}`, Channels);

  return answer.data.map(({ attributes }) => ({
    code: attributes.channel,
    name: attributes.title,
    active: attributes.is_active,
  }));
};

export const channelScreen = async (account: Account, screen: Screen) => {
  const answer = await send(account, '/auth/one_time_token', Token, {
    method: 'POST',
    body: {
      one_time_token: { property_id: screen.externalPropertyId, username: screen.username },
    },
  });

  const query = new URLSearchParams({
    oauth_session_key: answer.data.token,
    app_mode: 'headless',
    redirect_to: '/channels',
    property_id: screen.externalPropertyId,
    lng: screen.language,
  });

  return `${hostOf(account)}/auth/exchange?${query.toString()}`;
};
