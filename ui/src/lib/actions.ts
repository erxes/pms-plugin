/**
 * The action whose form a detail shows: `wanted` while it is offered, or while it is `held`,
 * the form already open, which stays until dismissed even once the record stops offering it
 * (a payment that closes its folio keeps its confirmation). A hidden one never opens anew.
 */
export const openFormOf = <A extends { key: string; hidden?: boolean }>(
  actions: A[],
  wanted: string | null | undefined,
  held: string | null,
) => actions.find((action) => action.key === wanted && (!action.hidden || action.key === held));
