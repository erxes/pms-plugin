import type { Outputs } from '~/lib/api.ts';

export type Approval = Outputs['approval']['list']['items'][number];

/** One request as its panel shows it, with whether the member may approve it alone. */
export type ApprovalRecord = Outputs['approval']['get'];
