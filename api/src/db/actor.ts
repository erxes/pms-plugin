import { AsyncLocalStorage } from 'node:async_hooks';

/**
 * Who is changing data: the member a procedure runs for, or none for a job. `source` names the
 * procedure (`reservation.update`) or the job (`job.pms-day-close`).
 */
export interface Actor {
  userId: string | null;
  source: string;
}

const actors = new AsyncLocalStorage<Actor>();

/** Runs `fn` as `actor`: every transaction it opens records that actor in the audit log. */
export const asActor = <T>(actor: Actor, fn: () => T) => actors.run(actor, fn);

/** The actor of the work running now; none outside a procedure or a job. */
export const currentActor = () => actors.getStore();
