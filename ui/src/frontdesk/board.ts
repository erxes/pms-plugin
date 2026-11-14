import type { Outputs } from '../lib/api.ts';

export type Board = Outputs['stay']['board'];

export type Arrival = Board['arrivals'][number];

export type Guest = Board['inHouse'][number];
