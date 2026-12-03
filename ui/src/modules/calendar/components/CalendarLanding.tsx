import type { Span } from '@/calendar/types/grid.ts';
import { Button } from 'erxes-ui';

/** The dashed outline of where a dragged bar would land, the whole height of its row. */
export const CalendarLanding = ({
  landing,
  label,
  assign,
  pending,
}: {
  landing: Span;
  label?: string;
  assign?: () => void;
  pending?: boolean;
}) => {
  const cssVariables: Record<`--${string}`, string> = {
    '--start': String(landing.start + 2),
    '--span': String(landing.span),
  };

  if (assign) {
    return (
      <Button
        variant="default"
        size="sm"
        className="pms-landing z-20 m-0.5 h-auto min-w-0 overflow-hidden"
        style={cssVariables}
        title={label}
        aria-label={label}
        disabled={pending}
        onClick={assign}
      >
        <span className="truncate">{label}</span>
      </Button>
    );
  }

  return (
    <div
      aria-hidden
      className="pms-landing pointer-events-none z-20 m-0.5 rounded border-2 border-dashed border-primary bg-primary/10"
      style={cssVariables}
    />
  );
};
