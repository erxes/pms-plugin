import { DeliveredEvent, type DeliveredEvent as Event } from '@erxes/plugin-sdk';

let serial = 0;

interface About {
  subjectId?: string;
  subjectType?: NonNullable<Event['data']['subjectType']>;
  entityId?: string;
  payload?: Record<string, unknown>;
  token?: string;
}

export const coreEvent = (org: string, type: string, about: About) => {
  serial += 1;

  const at = new Date().toISOString();
  const id = `event-${serial}`;

  return DeliveredEvent.parse({
    id,
    type,
    organizationId: org,
    createdAt: at,
    data: {
      id,
      source: 'core',
      type,
      version: 1,
      payload: about.payload ?? {},
      summary: null,
      link: null,
      subjectType: about.subjectType ?? (about.subjectId ? 'customer' : null),
      subjectId: about.subjectId ?? null,
      entityType: about.entityId ? 'product' : null,
      entityId: about.entityId ?? null,
      actorType: 'user',
      actorId: 'someone',
      agentKeyId: null,
      occurredAt: at,
      createdAt: at,
    },
  });
};

/** Sends `address` an event the way core delivers one, and answers the status. */
export const eventsTo =
  (address: () => string) => async (org: string, type: string, about: About) => {
    const response = await fetch(`${address()}/api/events`, {
      method: 'POST',
      headers: {
        authorization: `Bearer ${about.token ?? 'event'}`,
        'content-type': 'application/json',
      },
      body: JSON.stringify(coreEvent(org, type, about)),
    });

    return response.status;
  };
