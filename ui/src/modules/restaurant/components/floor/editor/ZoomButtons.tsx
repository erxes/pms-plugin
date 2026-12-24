import { IconFocusCentered, IconZoomIn, IconZoomOut } from '@tabler/icons-react';
import { Button, IconTip } from 'erxes-ui';
import { useTranslation } from 'react-i18next';
import type { BoardView } from './useView.ts';

/** Zooming the drawing out and in, and back to the whole plan. */
export const ZoomButtons = ({ view }: { view: BoardView }) => {
  const { t } = useTranslation('pms');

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
