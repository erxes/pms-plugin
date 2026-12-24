import { cn } from 'erxes-ui';
import { useTranslation } from 'react-i18next';
import { TableLabel, TableOutline } from '@/restaurant/components/floor/TableShapes.tsx';
import { BoxControl, type Start } from './BoxMark.tsx';
import type { DraftTable } from './draft.ts';
import type { Editor } from './useEditor.ts';

/** A table: picked by a press or focus, dragged, and moved by the keys. */
export const EditableTable = ({
  editor,
  table,
  start,
}: {
  editor: Editor;
  table: DraftTable;
  start: Start;
}) => {
  const { t } = useTranslation('pms');
  const selection = editor.selection;
  const picked = selection?.kind === 'table' && selection.key === table.key;
  const outside = editor.outside.has(table.key);

  return (
    <g className="group" strokeDasharray={outside ? '4 3' : undefined}>
      <TableOutline
        table={table}
        className={cn(
          outside && 'fill-destructive/10 stroke-destructive',
          !outside && 'fill-card',
          !outside && (picked ? 'stroke-primary' : 'stroke-muted-foreground'),
          'group-focus-within:stroke-ring',
        )}
      />
      <TableLabel
        table={table}
        label={table.name}
        className={cn(outside && 'fill-destructive-text')}
      />
      <BoxControl
        box={table}
        label={t('edit-table', '{{name}}, {{seats}} seats', {
          name: table.name,
          seats: table.seats,
        })}
        picked={picked}
        start={start}
        onPick={() => editor.select({ kind: 'table', key: table.key })}
        onChange={editor.changeTable}
        onRemove={() => editor.removeTable(table.key)}
      />
    </g>
  );
};
