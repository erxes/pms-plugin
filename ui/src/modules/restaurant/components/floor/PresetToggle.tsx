import { type Preset, PRESETS, presetOutline } from '@pms/api/outline';
import { IconTip, ToggleGroup } from 'erxes-ui';
import { useTranslation } from 'react-i18next';
import { RoomThumbnail } from '@/restaurant/components/floor/Room.tsx';

/** The preset room shapes' names, in the member's language. */
export const usePresetNames = (): Record<Preset, string> => {
  const { t } = useTranslation('pms');

  return {
    rectangle: t('shape-rectangle', 'Rectangle'),
    l: t('shape-l', 'L shape'),
    u: t('shape-u', 'U shape'),
    t: t('shape-t', 'T shape'),
  };
};

/** The preset room shapes, each drawn in the plan's size; the one the room is shows pressed. */
export const PresetToggle = ({
  value,
  width,
  depth,
  onChange,
}: {
  value: Preset | null;
  width: number;
  depth: number;
  onChange: (preset: Preset) => void;
}) => {
  const { t } = useTranslation('pms');
  const names = usePresetNames();

  return (
    <ToggleGroup
      aria-label={t('room-shape', 'Room shape')}
      variant="outline"
      size="sm"
      value={value ? [value] : []}
      onValueChange={([preset]) => {
        if (preset) onChange(preset);
      }}
    >
      {PRESETS.map((preset) => (
        <IconTip key={preset} label={names[preset]}>
          <ToggleGroup.Item value={preset} aria-label={names[preset]}>
            <RoomThumbnail outline={presetOutline(preset, width, depth)} className="h-4 w-6" />
          </ToggleGroup.Item>
        </IconTip>
      ))}
    </ToggleGroup>
  );
};
