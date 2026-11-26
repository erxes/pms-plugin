import {
  type Icon,
  IconCircle,
  IconFocusCentered,
  IconRectangle,
  IconSquare,
  IconZoomIn,
  IconZoomOut,
} from '@tabler/icons-react';
import { Button, IconTip, PageSubHeader, Separator } from 'erxes-ui';
import { useTranslation } from 'react-i18next';
import { PrintButton } from '@/restaurant/components/floor/PrintButton.tsx';
import { PresetToggle } from '@/restaurant/components/floor/PresetToggle.tsx';
import { presetOf, type TableKind } from './draft.ts';
import { FixtureMenu } from './FixtureMenu.tsx';
import type { Editor } from './useEditor.ts';

/** The preset shapes for the room being drawn; picking one redraws its walls. */
export const PresetPicker = ({ editor }: { editor: Editor }) => (
  <PresetToggle
    value={presetOf(editor.draft)}
    width={editor.draft.width}
    depth={editor.draft.depth}
    onChange={editor.applyPreset}
  />
);

const ZoomButtons = ({ editor }: { editor: Editor }) => {
  const { t } = useTranslation('pms');
  const { view } = editor;

  const buttons = [
    { label: t('zoom-out', 'Zoom out'), icon: IconZoomOut, onClick: () => view.zoomBy(1.25) },
    {
      label: t('fit', 'Fit to screen'),
      icon: IconFocusCentered,
      onClick: view.fit,
      disabled: view.fitted,
    },
    { label: t('zoom-in', 'Zoom in'), icon: IconZoomIn, onClick: () => view.zoomBy(0.8) },
  ];

  // The tooltip shows the label on hover only, so each icon button names itself too.
  return (
    <div className="flex items-center gap-1">
      {buttons.map(({ label, icon: ButtonIcon, onClick, disabled }) => (
        <IconTip key={label} label={label}>
          <Button
            variant="ghost"
            size="icon"
            aria-label={label}
            disabled={disabled}
            onClick={onClick}
          >
            <ButtonIcon />
          </Button>
        </IconTip>
      ))}
    </div>
  );
};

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
          <ZoomButtons editor={editor} />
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
