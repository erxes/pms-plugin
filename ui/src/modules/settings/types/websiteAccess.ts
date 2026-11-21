import type { Outputs, Inputs } from '~/lib/api.ts';

export type Access = Outputs['website']['get'];

export type Group = Inputs['website']['update']['access'][number];

export type Save = (change: Partial<Inputs['website']['update']>) => void;
