import type { Audit } from '@/days/types.ts';

type Check = Audit['checks'][number];

type Exception = Audit['exceptions'][number];

export type CheckKind = Check['kind'];

export type ExceptionKind = Exception['kind'];

/** One check of the close as the checklist shows it: what is left to do, if anything. */
export interface CheckGroup {
  kind: CheckKind;
  blocking: boolean;
  count: number;
  items: Check['items'];
  clear: false;
}

/** The checks with nothing left, folded into one group at the end. */
export interface ClearGroup {
  kind: 'clear';
  blocking: false;
  kinds: CheckKind[];
  items: [];
  clear: true;
}

/** What the member ticks before the close: each kind of exception the day keeps. */
export interface ReviewGroup {
  kind: 'review';
  blocking: false;
  items: Array<Exception & { ticked: boolean }>;
  clear: boolean;
}

export type AuditGroup = CheckGroup | ReviewGroup | ClearGroup;

/** Why the close cannot run: a mandatory check stands, or an exception is not ticked. */
export type CloseBlock = 'blocked' | 'unacknowledged';

/**
 * The day close as a checklist: the mandatory checks with something left first, then the
 * warnings, then the exceptions to tick, and every clear check folded into one group at the end.
 * The day closes only once no mandatory check stands and every exception kind is ticked.
 */
export const auditGroups = (
  checks: Check[],
  exceptions: Exception[],
  ticked: readonly ExceptionKind[],
): {
  groups: AuditGroup[];
  clearCount: number;
  total: number;
  canClose: boolean;
  reason: CloseBlock | null;
} => {
  const open = checks
    .filter((check) => check.count > 0)
    .map(({ kind, blocks, count, items }): CheckGroup => ({
      kind,
      blocking: blocks,
      count,
      items,
      clear: false,
    }));

  const blocking = open.filter((group) => group.blocking);
  const warnings = open.filter((group) => !group.blocking);
  const clearKinds = checks.filter((check) => check.count === 0).map((check) => check.kind);

  const review = exceptions.map((exception) => ({
    ...exception,
    ticked: ticked.includes(exception.kind),
  }));

  const unticked = review.some((exception) => !exception.ticked);

  const groups: AuditGroup[] = [...blocking, ...warnings];

  if (review.length > 0) {
    groups.push({ kind: 'review', blocking: false, items: review, clear: !unticked });
  }

  if (clearKinds.length > 0) {
    groups.push({ kind: 'clear', blocking: false, kinds: clearKinds, items: [], clear: true });
  }

  const reason: CloseBlock | null =
    blocking.length > 0 ? 'blocked' : unticked ? 'unacknowledged' : null;

  return {
    groups,
    clearCount: clearKinds.length,
    total: checks.length,
    canClose: reason === null,
    reason,
  };
};

export type AuditGroups = ReturnType<typeof auditGroups>;
