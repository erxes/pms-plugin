import { MIN_CORNERS } from '@pms/api/outline';
import { IconAlertTriangle, IconTrash } from '@tabler/icons-react';
import { Button, Input, ScrollArea, Switch } from 'erxes-ui';
import { useTranslation } from 'react-i18next';
import { usePresetNames } from '@/restaurant/components/floor/PresetToggle.tsx';
import { MAX_UNITS } from './box.ts';
import { type DraftProblem, presetOf } from './draft.ts';
import { FixtureProperties } from './FixtureProperties.tsx';
import { Field, NumberInput, Section, TableProperties } from './TableProperties.tsx';
import { PresetPicker } from './Toolbar.tsx';
import type { Editor } from './useEditor.ts';

/** Why the draft can't be saved, in the member's language. */
export const useProblemText = () => {
  const { t } = useTranslation('pms');

  return (problem: DraftProblem) => {
    if (problem.kind === 'name') return t('hall-name-missing', 'Give the hall a name.');

    if (problem.kind === 'label') {
      const name = problem.table.name.trim();

      return name
        ? t('table-name-taken', 'Another table is called {{name}}.', { name })
        : t('table-name-missing', 'Give the table a name.');
    }

    const walls = problem.problem;

    if (walls.kind === 'corners') {
      return t('walls-corners', 'A room has 3 to 64 corners.');
    }

    if (walls.kind === 'outside') {
      return t('walls-off-plan', 'The corner at {{x}}, {{y}} is off the plan.', {
        x: walls.corner.x,
        y: walls.corner.y,
      });
    }

    if (walls.kind === 'repeated') {
      return t('walls-repeated', 'Two corners are at {{x}}, {{y}}.', {
        x: walls.corner.x,
        y: walls.corner.y,
      });
    }

    return t('walls-cross', 'The room’s walls cross. Move a corner so they don’t.');
  };
};

/** The hall's name and the plan's size, with what stands in it. */
const HallFields = ({ editor }: { editor: Editor }) => {
  const { t } = useTranslation('pms');
  const { draft } = editor;
  const seats = draft.tables.reduce((sum, table) => sum + table.seats, 0);

  return (
    <Section title={t('hall', 'Hall')}>
      <Field id="hall-name" label={t('name', 'Name')}>
        <Input
          id="hall-name"
          value={draft.name}
          maxLength={100}
          aria-invalid={!draft.name.trim()}
          onChange={(event) => editor.rename(event.target.value)}
        />
      </Field>
      <div className="grid grid-cols-2 gap-3">
        <Field id="plan-width" label={t('room-width', 'Width')}>
          <NumberInput
            id="plan-width"
            value={draft.width}
            min={1}
            max={MAX_UNITS}
            onChange={(width) => editor.resize(width, draft.depth)}
          />
        </Field>
        <Field id="plan-depth" label={t('room-depth', 'Depth')}>
          <NumberInput
            id="plan-depth"
            value={draft.depth}
            min={1}
            max={MAX_UNITS}
            onChange={(depth) => editor.resize(draft.width, depth)}
          />
        </Field>
      </div>
      <p className="text-xs text-muted-foreground">
        {t('units-hint', 'In grid squares; a four-seat table takes 4 × 4.')}
      </p>
      <div className="flex items-center gap-2">
        <Switch
          id="hall-bookable"
          checked={draft.bookable}
          onCheckedChange={(bookable) => editor.setBookable(bookable)}
        />
        <label htmlFor="hall-bookable" className="text-sm">
          {t('hall-bookable', 'Guests book it whole (VIP or private room)')}
        </label>
      </div>
      <p className="text-xs text-muted-foreground">
        {t('hall-counts', '{{tables}} tables, {{seats}} seats', {
          tables: draft.tables.length,
          seats,
        })}
      </p>
    </Section>
  );
};

/** The room's shape: a preset to start from, and what is wrong with the walls drawn. */
const RoomWalls = ({ editor }: { editor: Editor }) => {
  const { t } = useTranslation('pms');
  const names = usePresetNames();
  const problemText = useProblemText();
  const preset = presetOf(editor.draft);

  return (
    <Section title={t('room-shape', 'Room shape')}>
      <div className="flex items-center gap-3">
        <PresetPicker editor={editor} />
        <span className="text-xs text-muted-foreground">
          {preset ? names[preset] : t('shape-own', 'Drawn by hand')}
        </span>
      </div>
      <p className="text-xs text-muted-foreground">
        {t(
          'room-shape-hint',
          'Start from a shape, then switch to Walls and drag the corners to match the room.',
        )}
      </p>
      {editor.problem?.kind === 'outline' && (
        <p role="alert" className="flex gap-2 text-xs text-destructive-text">
          <IconAlertTriangle className="size-4 shrink-0" />
          {problemText(editor.problem)}
        </p>
      )}
    </Section>
  );
};

/** The tables left outside the walls, each a button that picks it. */
const TablesOutside = ({ editor }: { editor: Editor }) => {
  const { t } = useTranslation('pms');
  const outside = editor.draft.tables.filter((table) => editor.outside.has(table.key));

  if (!outside.length) return null;

  return (
    <Section title={t('tables-outside', 'Outside the room')}>
      <p className="text-xs text-destructive-text">
        {t(
          'tables-outside-saves',
          'They save where they stand; move them inside the walls if they belong there.',
        )}
      </p>
      <div className="flex flex-wrap gap-2">
        {outside.map((table) => (
          <Button
            key={table.key}
            variant="outline"
            size="sm"
            onClick={() => editor.select({ kind: 'table', key: table.key })}
          >
            {table.name}
          </Button>
        ))}
      </div>
    </Section>
  );
};

/** Nothing picked: the hall, the room's shape, what to fix, and how the drawing works. */
const HallProperties = ({ editor }: { editor: Editor }) => {
  const { t } = useTranslation('pms');

  return (
    <>
      <HallFields editor={editor} />
      <RoomWalls editor={editor} />
      <TablesOutside editor={editor} />
      <p className="text-xs text-muted-foreground">
        {t(
          'editor-hint',
          'Drag a table, a room item or a corner to move it. Pull a corner handle to size it and the knob above to turn it. Press + on a wall to add a corner.',
        )}
      </p>
    </>
  );
};

/** A picked corner of the room: where it stands, and removing it. */
const CornerProperties = ({ editor, index }: { editor: Editor; index: number }) => {
  const { t } = useTranslation('pms');
  const corner = editor.draft.outline[index];
  const last = editor.draft.outline.length <= MIN_CORNERS;

  if (!corner) return null;

  return (
    <Section title={t('corner', 'Corner {{number}}', { number: index + 1 })}>
      <div className="grid grid-cols-2 gap-3">
        <Field id="corner-x" label={t('from-left', 'From left')}>
          <NumberInput
            id="corner-x"
            value={corner.x}
            min={0}
            max={editor.draft.width}
            onChange={(x) => editor.moveCorner(index, { x, y: corner.y })}
          />
        </Field>
        <Field id="corner-y" label={t('from-top', 'From top')}>
          <NumberInput
            id="corner-y"
            value={corner.y}
            min={0}
            max={editor.draft.depth}
            onChange={(y) => editor.moveCorner(index, { x: corner.x, y })}
          />
        </Field>
      </div>
      <Button
        variant="outline"
        tone="destructive"
        disabled={last}
        onClick={() => editor.removeCorner(index)}
      >
        <IconTrash />
        {t('remove-corner', 'Remove corner')}
      </Button>
      <p className="text-xs text-muted-foreground">
        {last
          ? t('corners-min', 'A room keeps at least 3 corners.')
          : t('corner-hint', 'Delete removes the picked corner too; Esc lets go of it.')}
      </p>
    </Section>
  );
};

/** The panel beside the drawing: what is picked on it, else the hall itself. */
export const EditorPanel = ({ editor }: { editor: Editor }) => {
  const { t } = useTranslation('pms');
  const { selection } = editor;

  const table =
    selection?.kind === 'table'
      ? editor.draft.tables.find((each) => each.key === selection.key)
      : undefined;

  const fixture =
    selection?.kind === 'fixture'
      ? editor.draft.fixtures.find((each) => each.id === selection.id)
      : undefined;

  return (
    <aside
      aria-label={t('editor-panel', 'Properties')}
      className="flex h-72 shrink-0 flex-col border-t bg-background md:h-auto md:w-80 md:border-t-0 md:border-l"
    >
      <ScrollArea className="min-h-0 flex-1">
        <div className="flex flex-col gap-6 p-4">
          {table && <TableProperties editor={editor} table={table} />}
          {fixture && <FixtureProperties editor={editor} fixture={fixture} />}
          {selection?.kind === 'corner' && (
            <CornerProperties editor={editor} index={selection.index} />
          )}
          {!table && !fixture && selection?.kind !== 'corner' && <HallProperties editor={editor} />}
        </div>
      </ScrollArea>
    </aside>
  );
};
