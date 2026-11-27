import { IconAlertTriangle, IconTrash } from '@tabler/icons-react';
import { Button, Input, Label, Select } from 'erxes-ui';
import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { TableQr } from '@/restaurant/components/floor/TableQr.tsx';
import { badLabelOf, type DraftTable, type TableKind } from './draft.ts';
import type { Editor } from './useEditor.ts';

type NumberField = 'seats' | 'width' | 'height' | 'x' | 'y' | 'rotation';

type Change = { table: DraftTable; onChange: (table: DraftTable) => void };

/** A labelled field of the panel: the label above its control. */
export const Field = ({
  id,
  label,
  children,
}: {
  id: string;
  label: string;
  children: ReactNode;
}) => (
  <div className="flex min-w-0 flex-col gap-1.5">
    <Label htmlFor={id}>{label}</Label>
    {children}
  </div>
);

/** A part of the panel under its heading. */
export const Section = ({ title, children }: { title: string; children: ReactNode }) => (
  <section className="flex flex-col gap-3">
    <h2 className="text-sm font-semibold">{title}</h2>
    {children}
  </section>
);

/** A whole number typed into the panel, kept as the draft's value until it is one. */
export const NumberInput = ({
  id,
  value,
  min,
  max,
  onChange,
}: {
  id: string;
  value: number;
  min?: number;
  max?: number;
  onChange: (value: number) => void;
}) => (
  <Input
    id={id}
    type="number"
    inputMode="numeric"
    min={min}
    max={max}
    value={Math.round(value)}
    onChange={(event) => {
      if (event.target.value !== '') onChange(Number(event.target.value));
    }}
  />
);

const KindPicker = ({ table, onChange }: Change) => {
  const { t } = useTranslation('pms');

  const kinds: { value: TableKind; label: string }[] = [
    { value: 'square', label: t('kind-square', 'Square') },
    { value: 'round', label: t('kind-round', 'Round') },
    { value: 'rectangle', label: t('kind-rectangle', 'Long') },
  ];

  return (
    <Field id="table-kind" label={t('table-kind', 'Shape')}>
      <Select value={table.kind} onValueChange={(kind: TableKind) => onChange({ ...table, kind })}>
        <Select.Trigger id="table-kind">
          <Select.Value>{kinds.find((kind) => kind.value === table.kind)?.label}</Select.Value>
        </Select.Trigger>
        <Select.Content>
          {kinds.map((kind) => (
            <Select.Item key={kind.value} value={kind.value}>
              {kind.label}
            </Select.Item>
          ))}
        </Select.Content>
      </Select>
    </Field>
  );
};

/** Seats, size, place and turn, in grid units and degrees. */
const PlacementFields = ({ table, onChange }: Change) => {
  const { t } = useTranslation('pms');

  const fields: { field: NumberField; label: string; min: number; max: number }[] = [
    { field: 'seats', label: t('Seats'), min: 1, max: 100 },
    { field: 'rotation', label: t('turn', 'Turn (°)'), min: 0, max: 359 },
    { field: 'width', label: t('width', 'Width'), min: 1, max: 200 },
    { field: 'height', label: t('depth', 'Depth'), min: 1, max: 200 },
    { field: 'x', label: t('from-left', 'From left'), min: 0, max: 200 },
    { field: 'y', label: t('from-top', 'From top'), min: 0, max: 200 },
  ];

  return (
    <div className="grid grid-cols-2 gap-3">
      {fields.map(({ field, label, min, max }) => (
        <Field key={field} id={`table-${field}`} label={label}>
          <NumberInput
            id={`table-${field}`}
            value={table[field]}
            min={min}
            max={max}
            onChange={(value) => onChange({ ...table, [field]: value })}
          />
        </Field>
      ))}
    </div>
  );
};

/** Why the picked table's name can't be saved, if it can't. */
const useNameError = (editor: Editor, table: DraftTable) => {
  const { t } = useTranslation('pms');

  if (badLabelOf(editor.draft)?.key !== table.key) return null;

  const name = table.name.trim();

  return name
    ? t('table-name-taken', 'Another table is called {{name}}.', { name })
    : t('table-name-missing', 'Give the table a name.');
};

/** The table's QR code, once it is saved: its downloads, and its card to print. */
const TableCode = ({ editor, table }: { editor: Editor; table: DraftTable }) => {
  const { t } = useTranslation('pms');
  const saved = editor.floor.tables.find((each) => each.id === table.id);

  if (!saved) {
    return (
      <p className="text-xs text-muted-foreground">
        {t('qr-after-save', 'Save the plan to make this table’s QR code.')}
      </p>
    );
  }

  return (
    <TableQr outlet={editor.outlet} tableId={saved.id} name={saved.name} hall={editor.floor.name} />
  );
};

/**
 * The picked table beside the drawing, changed as it is typed; the plan saves with Save. A
 * saved table shows its QR code; a new one gets its code once the plan is saved.
 */
export const TableProperties = ({ editor, table }: { editor: Editor; table: DraftTable }) => {
  const { t } = useTranslation('pms');
  const nameError = useNameError(editor, table);
  const onChange = editor.changeTable;

  return (
    <>
      <Section title={t('table-properties', 'Table')}>
        {editor.outside.has(table.key) && (
          <p role="alert" className="flex gap-2 text-xs text-destructive-text">
            <IconAlertTriangle className="size-4 shrink-0" />
            {t('table-outside', '{{name}} is outside the room. Move it inside the walls.', {
              name: table.name,
            })}
          </p>
        )}
        <Field id="table-name" label={t('Name')}>
          <Input
            id="table-name"
            value={table.name}
            maxLength={50}
            aria-invalid={nameError !== null}
            aria-describedby={nameError ? 'table-name-error' : undefined}
            onChange={(event) => onChange({ ...table, name: event.target.value })}
          />
          {nameError && (
            <p id="table-name-error" className="text-xs text-destructive-text">
              {nameError}
            </p>
          )}
        </Field>
        <KindPicker table={table} onChange={onChange} />
        <PlacementFields table={table} onChange={onChange} />
      </Section>
      <Section title={t('qr-code', 'QR code')}>
        <TableCode editor={editor} table={table} />
      </Section>
      <Button variant="outline" tone="destructive" onClick={() => editor.removeTable(table.key)}>
        <IconTrash />
        {t('remove-table', 'Remove table')}
      </Button>
    </>
  );
};
