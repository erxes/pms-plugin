import type { FolioDetail, Outputs } from '~/lib/api.ts';

export interface FormProps {
  folio: FolioDetail;
  done: () => void;
}

export type Requested = Outputs['payment']['request'];
