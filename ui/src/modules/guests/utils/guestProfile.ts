import { text } from '~/lib/form.ts';
import type { Guest } from '~/lib/api.ts';
import { ORPCError } from '@orpc/client';

export const ownOf = (form: FormData) => ({
  nationality: text(form, 'nationality'),
  preferences: text(form, 'preferences'),
  notes: text(form, 'notes'),
});

export const personalOf = (form: FormData) => ({
  documentType: text(form, 'documentType'),
  documentNumber: text(form, 'documentNumber'),
});

export const documentOf = (guest: Guest) =>
  guest.personalHidden ? '' : [guest.documentType, guest.documentNumber].filter(Boolean).join(' ');

export const notFound = (error: unknown) =>
  error instanceof ORPCError && error.code === 'NOT_FOUND';
