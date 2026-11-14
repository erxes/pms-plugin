import type { FolioDetail } from '../lib/api.ts';

export type Item = FolioDetail['items'][number];

export type Payment = FolioDetail['payments'][number];
