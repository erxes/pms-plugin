import { type Icon, IconCircle, IconRectangle, IconSquare } from '@tabler/icons-react';
import { Button, PageSubHeader, Separator } from 'erxes-ui';
import { useTranslation } from 'react-i18next';
import { PrintButton } from '@/restaurant/components/floor/PrintButton.tsx';
import { PresetToggle } from '@/restaurant/components/floor/PresetToggle.tsx';
import { presetOf, type TableKind } from './draft.ts';
import { FixtureMenu } from './FixtureMenu.tsx';
import type { Editor } from './useEditor.ts';
import { ZoomButtons } from './ZoomButtons.tsx';

/** The preset shapes for the room being drawn; picking one redraws its walls. */
export const PresetPicker = ({ editor }: { editor: Editor }) => (
  <PresetToggle
    value={presetOf(editor.draft)}
    width={editor.draft.width}
    depth={editor.draft.depth}
    onChange={editor.applyPreset}
  />
);

/** One bar above the drawing: tables and room items to add, the room's shape, the view, QR. */
export const Toolbar = ({ editor }: { editor: Editor }) => {
  const { t } = useTranslation('pms');

  const kinds: { kind: TableKind; label: string; icon: Icon }[] = [
    { kind: 'square', label: t('add-square', 'Square'), icon: IconSquare },
    { kind: 'round', label: t('add-round', 'Round'), icon: IconCircle },
    { kind: 'rectangle', label: t('add-long', 'Long'), icon: IconRectangle },
  ];

  return (
    <PageSubHeader>
      <div className="flex w-full flex-wrap items-center gap-2">
        {kinds.map(({ kind, label, icon: KindIcon }) => (
          <Button key={kind} variant="ghost" size="sm" onClick={() => editor.addTable(kind)}>
            <KindIcon />
            {label}
          </Button>
        ))}
        <FixtureMenu editor={editor} />
        <Separator orientation="vertical" className="h-5" />
        <PresetPicker editor={editor} />
        <div className="ml-auto flex items-center gap-2">
          <ZoomButtons view={editor.view} />
          <PrintButton
            outlet={editor.outlet}
            hall={editor.floor.name}
            tables={editor.floor.tables}
            map={editor.floor}
          />
        </div>
      </div>
    </PageSubHeader>
  );
};
