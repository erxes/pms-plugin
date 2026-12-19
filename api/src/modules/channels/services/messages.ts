import type { Tx } from '#/db/client.ts';
import {
  type MESSAGE_DIRECTIONS,
  type MESSAGE_KINDS,
  type MESSAGE_RESULTS,
  channelMessages,
} from '#/db/schema/channels.ts';
import { ChannelError } from '../adapter.ts';

export interface Message {
  direction?: (typeof MESSAGE_DIRECTIONS)[number];
  kind: (typeof MESSAGE_KINDS)[number];
  result: (typeof MESSAGE_RESULTS)[number];
  httpStatus?: number | null;
  summary: string;
  error?: string | null;
  externalId?: string | null;
  cells?: number;
  durationMs?: number;
  payload?: unknown;
}

/** One line of a connection's sync log: what PMS asked or was told, and how it went. */
export const logMessage = (tx: Tx, orgId: string, connectionId: string, message: Message) =>
  tx.insert(channelMessages).values({
    orgId,
    connectionId,
    direction: message.direction ?? 'out',
    kind: message.kind,
    result: message.result === 'dead' ? 'retry' : message.result,
    exhausted: message.result === 'dead',
    httpStatus: message.httpStatus ?? null,
    summary: message.summary,
    error: message.error ?? null,
    externalId: message.externalId ?? null,
    cells: message.cells ?? 0,
    durationMs: message.durationMs ?? 0,
    payload: message.payload ?? null,
  });

/** A failed call to the channel manager as a log line; any other error goes on. */
export const failureOf = (error: unknown, kind: Message['kind'], summary: string): Message => {
  if (!(error instanceof ChannelError)) throw error;

  return { kind, result: error.result, httpStatus: error.status, summary, error: error.message };
};
