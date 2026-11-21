import type { ComponentType } from 'react';

export type Own = { label: string; places: { id: string; name: string }[] | undefined }[];

export interface Choice {
  name: string;
  hint: string;
  icon: ComponentType<{ className?: string }>;
}
