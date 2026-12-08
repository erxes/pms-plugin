import type { FolioDetail, Inputs, Outputs } from '~/lib/api.ts';

export type CashPoint = NonNullable<Inputs['payment']['record']['cashAt']>;

export interface FormProps {
  folio: Pick<FolioDetail, 'id' | 'propertyId' | 'currency' | 'totals'>;
  /** The amount to take, and the most the form takes. */
  amountDue?: number;
  /**
   * A deposit still owed, paid ahead of its charges: filled in (empty when nothing is owed), and
   * no hint that the payment is more than the balance.
   */
  depositOwed?: number;
  done: () => void;
}

export type Requested = Outputs['payment']['request'];
