import type { Outputs } from '~/lib/api.ts';

/** A cash drawer shift: its counts, its takings per method and the cash the drawer should hold. */
export type Shift = Outputs['shift']['list']['items'][number];

/** A shift with every payment, refund and cash move it took. */
export type ShiftDetail = Outputs['shift']['get'];

export type Movement = ShiftDetail['movements'][number];

/** What a shift's panel opens straight onto, from the shift bar. */
export type ShiftAction = 'cash' | 'close';
