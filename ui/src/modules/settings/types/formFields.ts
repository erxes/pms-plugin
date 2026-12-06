import type { ComponentType } from 'react';

export interface Choice {
  name: string;
  hint: string;
  icon: ComponentType<{ className?: string }>;
}
