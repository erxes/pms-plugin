import { DeliveredEvent } from '@erxes/plugin-sdk';

let serial = 0;

interface About {
  subjectId?: string;
  entityId?: string;
  payload?: Record<string, unknown>;
  token?: string;
}

/** Sends `address` an event the way core delivers one, and answers the status. */
export const eventsTo =
  (address: () => string) => async (org: string, type: string, about: About) => {
    serial += 1;

    const at = new Date().toISOString();
    const id = `event-${serial}`;

    const event = DeliveredEvent.parse({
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
        subjectType: about.subjectId ? 'customer' : null,
        subjectId: about.subjectId ?? null,
        entityType: about.entityId ? 'product' : null,
        entityId: about.entityId ?? null,
        actorType: 'user',
        actorId: 'someone',
        occurredAt: at,
        createdAt: at,
      },
    });

    const response = await fetch(`${address()}/api/events`, {
      method: 'POST',
      headers: {
        authorization: `Bearer ${about.token ?? 'event'}`,
        'content-type': 'application/json',
      },
      body: JSON.stringify(event),
    });

    return response.status;
  };
