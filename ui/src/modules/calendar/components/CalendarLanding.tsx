import type { Span } from '@/calendar/types/grid.ts';

/** The dashed outline of where a dragged bar would land, the whole height of its row. */
export const CalendarLanding = ({ landing }: { landing: Span }) => {
  const cssVariables: Record<`--${string}`, string> = {
    '--start': String(landing.start + 2),
    '--span': String(landing.span),
  };

  return (
    <div
      aria-hidden
      className="pms-landing pointer-events-none z-20 m-0.5 rounded border-2 border-dashed border-primary bg-primary/10"
      style={cssVariables}
    />
  );
};
