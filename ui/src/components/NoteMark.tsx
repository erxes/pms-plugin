import { IconNote } from '@tabler/icons-react';
import { cn } from 'erxes-ui';
import { useTranslation } from 'react-i18next';
import type { NoteMark as Mark } from '~/lib/notes.ts';

/**
 * Says a booking has notes. An important one sits in a ringed chip on the page background, so it
 * stands out on any bar colour in light and dark; a plain one takes the colour of its text.
 */
export const NoteMark = ({ mark, className }: { mark: Mark; className?: string }) => {
  const { t } = useTranslation('pms');
  const important = mark === 'important';

  const label = important
    ? t('note-mark-important', 'Has important notes')
    : t('note-mark', 'Has notes');

  return (
    <span
      title={label}
      className={cn(
        'inline-flex shrink-0 items-center justify-center',
        important && 'rounded-xs bg-background p-px text-warning-text ring-1 ring-warning',
        className,
      )}
    >
      <IconNote className="size-3.5" aria-hidden />
      <span className="sr-only">{label}</span>
    </span>
  );
};
