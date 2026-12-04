import type { InferClientInputs, InferClientOutputs } from '@orpc/client';
import type { Client } from '@pms/api';

export type Outputs = InferClientOutputs<Client>;

export type Inputs = InferClientInputs<Client>;

export type Property = Outputs['property']['get'];

export type RoomType = Outputs['roomType']['list']['items'][number];

export type Room = Outputs['room']['get'];

export type RatePlan = Outputs['ratePlan']['list']['items'][number];

export type Rate = Outputs['rate']['list']['items'][number];

export type ReservationTagged = Outputs['reservation']['list']['items'][number];

export type ReservationListed = Omit<ReservationTagged, 'tags'>;

export type ReservationDetail = Outputs['reservation']['get'];

export type Guest = Outputs['guest']['get'];

export type Task = Outputs['housekeeping']['list']['items'][number];

export type Order = Outputs['maintenance']['list']['items'][number];

export type FolioListed = Outputs['folio']['list']['items'][number];

export type FolioDetail = Outputs['folio']['get'];

export type Settings = Outputs['settings']['get'];
