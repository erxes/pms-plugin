import type { FolioDetail, Outputs } from '~/lib/api.ts';

export interface FormProps {
  folio: Pick<FolioDetail, 'id' | 'propertyId' | 'currency' | 'totals'>;
  amountDue?: number;
  done: () => void;
}

export type Requested = Outputs['payment']['request'];
