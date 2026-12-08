import type { Outputs } from '~/lib/api.ts';

export type Drawer = Outputs['drawer']['current'];

export type Shift = NonNullable<Drawer['shift']>;

export type Movement = Drawer['movements'][number];

export type CashEntry = { kind: 'open' } | { kind: 'add' | 'remove'; shiftId: string };

export type CountEntry = { kind: 'submit' | 'accept'; shift: Shift; override: boolean };
