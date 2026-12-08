import { atom } from 'jotai';
import type { ShiftAction } from '@/shifts/types.ts';

export const shiftActionState = atom<{ shiftId: string; action: ShiftAction } | null>(null);
