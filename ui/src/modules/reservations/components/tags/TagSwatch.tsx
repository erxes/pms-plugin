import { IconChevronDown } from '@tabler/icons-react';
import { cn, ColorPicker } from 'erxes-ui';
import { useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';

/** The picker's swatches, named as erxes-ui names its colours so their labels are translated. */
const TAG_COLORS = {
  red: '#dc2626',
  orange: '#f97316',
  amber: '#f59e0b',
  green: '#16a34a',
  emerald: '#059669',
  cyan: '#06b6d4',
  blue: '#2563eb',
  indigo: '#4f46e5',
  violet: '#7c3aed',
  pink: '#db2777',
};

const PALETTE = Object.values(TAG_COLORS);

/** A new tag's colour, cycling through the palette so neighbouring tags differ. */
export const nextTagColor = (count: number) => PALETTE[count % PALETTE.length] ?? TAG_COLORS.blue;

const HEX = /^#[0-9a-f]{6}$/i;

/** A tag's colour as a dot; a tag without one shows in the muted colour. */
export const TagDot = ({ color, className }: { color: string | null; className?: string }) => {
  const swatch: Record<`--${string}`, string> = color ? { '--swatch': color } : {};

  return (
    <span
      aria-hidden
      className={cn(
        'size-2 shrink-0 rounded-full',
        color ? 'bg-(--swatch)' : 'bg-muted-foreground/50',
        className,
      )}
      style={swatch}
    />
  );
};

/**
 * A dot that opens the colour swatches. A colour typed or dragged in the picker is kept here and
 * saved once, when the picker closes on a whole `#rrggbb` value.
 */
export const TagColorPicker = ({
  color,
  onChange,
  disabled,
}: {
  color: string | null;
  onChange: (color: string) => void;
  disabled?: boolean;
}) => {
  const { t } = useTranslation('pms');
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState(color ?? '');
  // A swatch sets the value and closes the picker in one go, before `draft` re-renders.
  const latest = useRef(draft);

  const change = (next: string) => {
    latest.current = next;
    setDraft(next);
  };

  const toggle = (next: boolean) => {
    setOpen(next);

    if (next) {
      change(color ?? '');

      return;
    }

    const value = latest.current.toLowerCase();

    // Picking a swatch closes the picker twice; the second close finds nothing new to save.
    latest.current = color ?? '';

    if (HEX.test(value) && value !== color) onChange(value);
  };

  return (
    <ColorPicker.Provider
      value={draft}
      onValueChange={change}
      colors={TAG_COLORS}
      open={open}
      onOpenChange={toggle}
    >
      <ColorPicker.Trigger
        aria-label={t('Tag colour')}
        disabled={disabled}
        // The trigger fills its row by default, which would leave the tag's name no room.
        className="w-auto shrink-0"
      >
        <TagDot color={open && HEX.test(draft) ? draft : color} className="size-3" />
        <IconChevronDown className="size-3 text-muted-foreground" aria-hidden />
      </ColorPicker.Trigger>
      <ColorPicker.Content setOpen={toggle} />
    </ColorPicker.Provider>
  );
};
