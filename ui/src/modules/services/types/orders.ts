import type { ReactNode } from 'react';
import type { Outputs } from '~/lib/api.ts';

export type ServiceOrderRecord = Outputs['serviceOrder']['get'];

/** The stay an order is for: its reservation, and the property whose menu it orders from. */
export interface OrderStay {
  id: string;
  propertyId: string;
}

export interface OrderDraft {
  onCreated: (id: string) => void;
  onCancel: () => void;
}

export type InHouse = Outputs['serviceOrder']['inHouse'][number];

export interface OrderFormProps extends OrderDraft {
  stay: OrderStay | undefined;
  picker?: ReactNode;
}

export interface StayListProps {
  /** A check's property: its guests, looked up as restaurant staff. */
  checkAt?: string;
  propertyId?: string;
  value?: InHouse;
  onPick: (stay?: InHouse) => void;
}

export interface OrderDetailsProps {
  order: ServiceOrderRecord;
}
