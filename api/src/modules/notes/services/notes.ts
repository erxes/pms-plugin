import type { PluginMember } from '@erxes/plugin-sdk';
import { and, desc, eq, inArray, isNull, or, type SQLWrapper, sql } from 'drizzle-orm';
import type { Tx } from '#/db/client.ts';
import { recordAudit } from '#/db/outbox.ts';
import { notes } from '#/db/schema/notes.ts';
import { found } from '#/lib/errors.ts';
import {
  type Note,
  type NoteSubject,
  noteColumns,
  noteOf,
  type SubjectType,
} from '../models/model.ts';
import { recordOf, type SubjectRecord } from './records.ts';
import { assertCanWrite, subjectOf } from './subjects.ts';

/** The organisation `withOrg` opened the transaction for. */
const orgOf = async (tx: Tx) => {
  const { rows } = await tx.execute<{ org: string | null }>(
    sql`select current_setting('app.org_id', true) as org`,
  );

  const org = rows[0]?.org;

  if (!org) throw new Error('A note without a member must be written inside withOrg');

  return org;
};

const audit = (
  tx: Tx,
  member: PluginMember | null,
  orgId: string,
  record: SubjectRecord,
  action: 'added' | 'changed' | 'removed',
  changes: Record<string, unknown>,
) =>
  recordAudit(tx, {
    orgId,
    userId: member?.userId ?? null,
    action: `pms.note.${action}`,
    targetType: record.target.entityType,
    targetId: record.target.entityId,
    targetLabel: record.label,
    changes,
  });

/**
 * Adds a note to `subject` (`NOT_FOUND` when the organisation has no such record) and audits
 * it. `member` is null when PMS writes it itself, as from a channel manager's booking.
 */
export const addNote = async (
  tx: Tx,
  member: PluginMember | null,
  input: { subject: NoteSubject; body: string; important?: boolean; propertyId?: string },
): Promise<Note> => {
  const record = await subjectOf(tx, input.subject, input.propertyId);
  const orgId = member?.orgId ?? (await orgOf(tx));

  const [saved] = await tx
    .insert(notes)
    .values({
      orgId,
      propertyId: record.propertyId,
      subjectType: input.subject.type,
      subjectId: input.subject.id,
      body: input.body.trim(),
      important: input.important ?? false,
      createdBy: member?.userId ?? null,
    })
    .returning(noteColumns);

  const note = noteOf(found(saved, 'note'));

  await audit(tx, member, orgId, record, 'added', {
    note: note.id,
    subject: note.subject,
    body: note.body,
    important: note.important,
  });

  return note;
};

/**
 * Adds the notes a form typed with a record as a note on it. Empty text adds none, and neither
 * does text the record already has as a note, so a rerun import or a guest typed again with the
 * same notes adds no copy, while new text from a returning guest still lands.
 */
export const addTypedNote = async (
  tx: Tx,
  member: PluginMember,
  subject: NoteSubject,
  typed: string | undefined,
) => {
  const body = typed?.trim();

  if (!body) return;

  const [same] = await tx
    .select({ id: notes.id })
    .from(notes)
    .where(
      and(
        eq(notes.subjectType, subject.type),
        eq(notes.subjectId, subject.id),
        eq(notes.body, body),
      ),
    )
    .limit(1);

  if (!same) await addNote(tx, member, { subject, body });
};

/**
 * A note to change or remove, locked, with its subject's record. A subject that is gone leaves
 * its audit entry on its property, or on the note itself for a guest, so the note can still go.
 */
const lockNote = async (tx: Tx, id: string) => {
  const [row] = await tx
    .select({ ...noteColumns, propertyId: notes.propertyId })
    .from(notes)
    .where(eq(notes.id, id))
    .for('update');

  const { propertyId, ...rest } = found(row, 'note');
  const note = noteOf(rest);

  const record: SubjectRecord = (await recordOf(tx, note.subject, propertyId ?? undefined)) ?? {
    propertyId,
    label: '',
    target: propertyId
      ? { entityType: 'property', entityId: propertyId }
      : { entityType: 'guest', entityId: note.subject.id },
  };

  return { note, record };
};

/** Changes a note's text or importance; nothing is written or audited when neither changes. */
export const changeNote = async (
  tx: Tx,
  member: PluginMember,
  id: string,
  change: { body?: string; important?: boolean },
): Promise<Note> => {
  const { note, record } = await lockNote(tx, id);

  assertCanWrite(member, note.subject.type);

  const changes = Object.fromEntries(
    (['body', 'important'] as const)
      .filter((field) => change[field] !== undefined && change[field] !== note[field])
      .map((field) => [field, { from: note[field], to: change[field] }]),
  );

  if (Object.keys(changes).length === 0) return note;

  const [saved] = await tx
    .update(notes)
    .set({ ...change, updatedBy: member.userId })
    .where(eq(notes.id, id))
    .returning(noteColumns);

  await audit(tx, member, member.orgId, record, 'changed', { note: id, ...changes });

  return noteOf(found(saved, 'note'));
};

export const removeNote = async (tx: Tx, member: PluginMember, id: string) => {
  const { note, record } = await lockNote(tx, id);

  assertCanWrite(member, note.subject.type);

  await tx.delete(notes).where(eq(notes.id, id));
  await audit(tx, member, member.orgId, record, 'removed', { note: id, body: note.body });

  return { id };
};

/**
 * Deletes the notes of the `type` records in `ids` (a list or a subquery). Call it wherever such
 * a record is deleted for good, so its notes go with it.
 */
export const removeNotesOf = (tx: Tx, type: SubjectType, ids: string[] | SQLWrapper) =>
  tx.delete(notes).where(and(eq(notes.subjectType, type), inArray(notes.subjectId, ids)));

/** Deletes every note kept at a property, for when the property itself is deleted. */
export const removePropertyNotes = (tx: Tx, propertyId: string) =>
  tx.delete(notes).where(eq(notes.propertyId, propertyId));

/**
 * The notes of each subject kept at `propertyId` or, for a guest, at none, important first, then
 * the latest change first.
 */
export const notesOf = async (tx: Tx, subjects: NoteSubject[], propertyId: string) => {
  const rows = await tx
    .select(noteColumns)
    .from(notes)
    .where(
      and(
        or(isNull(notes.propertyId), eq(notes.propertyId, propertyId)),
        or(
          ...subjects.map((one) =>
            and(eq(notes.subjectType, one.type), eq(notes.subjectId, one.id)),
          ),
        ),
      ),
    )
    .orderBy(desc(notes.important), desc(notes.updatedAt), desc(notes.id));

  return (subject: NoteSubject) =>
    rows
      .filter((row) => row.subjectType === subject.type && row.subjectId === subject.id)
      .map(noteOf);
};

/** Moves the notes of the `type` records in `fromIds` onto `toId`, as when guests are merged. */
export const moveNotesOf = (tx: Tx, type: SubjectType, fromIds: string[], toId: string) =>
  tx
    .update(notes)
    .set({ subjectId: toId })
    .where(and(eq(notes.subjectType, type), inArray(notes.subjectId, fromIds)));
