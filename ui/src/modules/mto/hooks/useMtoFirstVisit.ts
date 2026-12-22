import { ORPCError } from '@orpc/client';
import { storedFamily } from 'erxes-ui';
import { useStore } from 'jotai';
import { useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { z } from 'zod';
import { MTO_ACCESS, useAccess } from '~/lib/access.tsx';
import { useMtoRegistration } from './useMto.ts';

/** Whether a member has opened PMS's start page in an organisation, under `<orgId>:<userId>`. */
const firstVisitState = storedFamily({
  key: 'pms:mto-first-visit',
  schema: z.boolean(),
  initial: false,
});

const REGISTRATION_PAGE = '/pms/mto/registration';

/**
 * The first time a member who may fill MTO's registration opens PMS's start page in a workspace
 * connected to MTO, sends them to the registration while it is not sent yet. It is remembered
 * per organisation and member in this browser, sent there or not. True while it decides or sends,
 * when the start page waits.
 */
export const useMtoFirstVisit = () => {
  const navigate = useNavigate();
  // Read without subscribing: marking the visit must not show the start page before it moves.
  const store = useStore();
  const { loading, can, mtoConnected, orgId, userId } = useAccess();
  const visit = orgId && userId ? firstVisitState(`${orgId}:${userId}`) : null;

  const first = !loading && visit !== null && mtoConnected && can(MTO_ACCESS) && !store.get(visit);

  const registration = useMtoRegistration(first);
  const deciding = first && registration.isPending;

  const unsent =
    registration.data?.registration.status === 'draft' ||
    (registration.error instanceof ORPCError && registration.error.code === 'MTO_NO_REGISTRATION');

  const moving = first && !deciding && unsent;

  useEffect(() => {
    if (!first || deciding || !visit) return;

    if (moving) void navigate(REGISTRATION_PAGE, { replace: true });

    store.set(visit, true);
  }, [first, deciding, moving, visit, store, navigate]);

  return deciding || moving;
};
