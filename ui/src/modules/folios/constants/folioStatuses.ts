import type { FolioListed } from '~/lib/api.ts';

export const STATUSES = ['open', 'closed'] as const satisfies FolioListed['status'][];
