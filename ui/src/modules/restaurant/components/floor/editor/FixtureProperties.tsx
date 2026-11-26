import { IconCopy, IconTrash } from '@tabler/icons-react';
import { Button, cn, Input, Select } from 'erxes-ui';
import { useTranslation } from 'react-i18next';
import { FIXTURE_TONES, useFixtureNames } from '@/restaurant/components/floor/Fixtures.tsx';
import type { Fixture, FixtureTone } from '@/restaurant/types.ts';
import { Field, NumberInput, Section } from './TableProperties.tsx';
import type { Editor } from './useEditor.ts';

const TONES = Object.keys(FIXTURE_TONES).filter((tone): tone is FixtureTone =>
  Object.hasOwn(FIXTURE_TONES, tone),
);

/** The fixture's colour, one of the theme's, as swatches. */
const TonePicker = ({
  value,
  onChange,
}: {
  value: FixtureTone;
  onChange: (tone: FixtureTone) => void;
}) => {
  const { t } = useTranslation('pms');

  return (
    <div aria-label={t('colour', 'Colour')} className="flex gap-2">
      {TONES.map((tone) => (
        <button
          key={tone}
          type="button"
          aria-pressed={tone === value}
          aria-label={tone}
          onClick={() => onChange(tone)}
          className={cn(
            'size-6 rounded-md border-2',
            FIXTURE_TONES[tone].swatch,
            tone === value ? 'ring-2 ring-ring ring-offset-1' : 'border-transparent',
          )}
        />
      ))}
    </div>
  );
};

type NumberKey = 'width' | 'height' | 'x' | 'y' | 'rotation';

/** A picked fixture: its kind, name, colour, size, place and turn, and copying or removing it. */
export const FixtureProperties = ({ editor, fixture }: { editor: Editor; fixture: Fixture }) => {
  const { t } = useTranslation('pms');
  const names = useFixtureNames();
  const change = (next: Partial<Fixture>) => editor.changeFixture({ ...fixture, ...next });

  const numbers: { key: NumberKey; label: string; min: number; max: number }[] = [
    { key: 'width', label: t('width', 'Width'), min: 1, max: 200 },
    { key: 'height', label: t('depth', 'Depth'), min: 1, max: 200 },
    { key: 'x', label: t('from-left', 'From left'), min: 0, max: 200 },
    { key: 'y', label: t('from-top', 'From top'), min: 0, max: 200 },
    { key: 'rotation', label: t('turn', 'Turn (°)'), min: 0, max: 359 },
  ];

  return (
    <Section title={names[fixture.kind]}>
      <Field id="fixture-kind" label={t('fixture-kind', 'Kind')}>
        <Select
          value={fixture.kind}
          onValueChange={(kind: Fixture['kind'] | null) => {
            if (kind) change({ kind });
          }}
        >
          <Select.Trigger id="fixture-kind">
            <Select.Value>{names[fixture.kind]}</Select.Value>
          </Select.Trigger>
          <Select.Content>
            {Object.entries(names).map(([kind, name]) => (
              <Select.Item key={kind} value={kind}>
                {name}
              </Select.Item>
            ))}
          </Select.Content>
        </Select>
      </Field>
      <Field id="fixture-label" label={t('fixture-label', 'Name on the plan')}>
        <Input
          id="fixture-label"
          value={fixture.label}
          maxLength={60}
          placeholder={names[fixture.kind]}
          onChange={(event) => change({ label: event.target.value })}
        />
      </Field>
      <Field id="fixture-tone" label={t('colour', 'Colour')}>
        <TonePicker value={fixture.tone} onChange={(tone) => change({ tone })} />
      </Field>
      <div className="grid grid-cols-2 gap-3">
        {numbers.map(({ key, label, min, max }) => (
          <Field key={key} id={`fixture-${key}`} label={label}>
            <NumberInput
              id={`fixture-${key}`}
              value={fixture[key]}
              min={min}
              max={max}
              onChange={(value) => change({ [key]: value })}
            />
          </Field>
        ))}
      </div>
      <div className="flex gap-2">
        <Button variant="outline" onClick={() => editor.copyFixture(fixture)}>
          <IconCopy />
          {t('copy', 'Copy')}
        </Button>
        <Button
          variant="outline"
          tone="destructive"
          onClick={() => editor.removeFixture(fixture.id)}
        >
          <IconTrash />
          {t('remove', 'Remove')}
        </Button>
      </div>
      <p className="text-xs text-muted-foreground">
        {t(
          'fixture-hint',
          'Drag it to move, its corner to size it and the knob to turn it. R turns, Delete removes.',
        )}
      </p>
    </Section>
  );
};
