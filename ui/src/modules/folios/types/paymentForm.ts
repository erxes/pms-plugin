import type { FolioDetail, Outputs } from '~/lib/api.ts';

export interface FormProps {
  folio: Pick<FolioDetail, 'id' | 'propertyId' | 'currency' | 'totals'>;
  /** The amount to take, and the most the form takes. */
  amountDue?: number;
  /** The amount filled in when none is due, which staff may raise: a deposit still owed. */
  suggested?: number;
  done: () => void;
}

export type Requested = Outputs['payment']['request'];
