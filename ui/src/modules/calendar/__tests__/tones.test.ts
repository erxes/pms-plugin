import { expect, it } from 'vite-plus/test';
import { roomStateFill } from '~/modules/rooms/utils/roomStates.ts';
import { BAR_TONES, FALLBACK_TONE, SWATCHES } from '@/calendar/constants/tones.ts';

it.each([
  ['vacant_clean', 'bg-success'],
  ['inspected', 'bg-success/60'],
  ['vacant_dirty', 'bg-warning'],
  ['occupied', 'bg-info'],
  ['out_of_order', 'bg-destructive'],
  ['out_of_service', 'bg-warning/55'],
  ['new_state', 'bg-muted-foreground/50'],
])('gives %s a recognizable fill in the room summary', (state, fill) => {
  expect(roomStateFill(state)).toBe(fill);
});

it('uses the same category fills for the calendar legend and its bookings', () => {
  const fills = SWATCHES.map(([tone, style]) => ({
    tone,
    fill: style.split(' ').find((word) => word.startsWith('bg-')),
  }));

  expect(fills).toEqual([
    { tone: 'pending', fill: 'bg-warning/20' },
    { tone: 'hold_expired', fill: 'bg-muted/60' },
    { tone: 'confirmed', fill: 'bg-success/20' },
    { tone: 'checked_in', fill: 'bg-info/20' },
    { tone: 'overstay', fill: 'bg-info/20' },
    { tone: 'checked_out', fill: 'bg-primary/10' },
    { tone: 'out_of_order', fill: 'bg-destructive/20' },
    { tone: 'out_of_service', fill: 'bg-warning/10' },
    { tone: 'temporary_hold', fill: 'bg-primary/10' },
  ]);

  for (const { tone, fill } of fills) {
    expect(BAR_TONES[tone]?.split(' ')).toContain(fill);
  }

  expect(new Map(SWATCHES).get('out_of_service')?.split(' ')).toContain('border-dashed');
  expect(BAR_TONES.out_of_service?.split(' ')).toContain('border-dashed');
  expect(FALLBACK_TONE.split(' ')).toContain('bg-muted');
});

it('shows an expired hold apart from a live one, on the bars and in the legend', () => {
  const legend = new Map(SWATCHES);

  expect(BAR_TONES.hold_expired).toBeDefined();
  expect(BAR_TONES.hold_expired).not.toBe(BAR_TONES.pending);
  expect(legend.get('hold_expired')).toBeDefined();
  expect(legend.get('hold_expired')).not.toBe(legend.get('pending'));
});
