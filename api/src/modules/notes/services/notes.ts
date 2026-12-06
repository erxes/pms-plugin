import type { PluginMember } from '@erxes/plugin-sdk';
import { and, desc, eq, or, sql } from 'drizzle-orm';
import type { Tx } from '#/db/client.ts';
import { recordAudit } from '#/db/outbox.ts';
import { notes } from '#/db/schema/notes.ts';
import { found } from '#/lib/errors.ts';
import { type Note, type NoteSubject, noteColumns, noteOf } from '../models/model.ts';
import type { SubjectRecord } from './records.ts';
import { subjectOf } from './subjects.ts';

/** The organisation `withOrg` opened the transaction for. */
const orgOf = async (tx: Tx) => {
  const { rows } = await tx.execute<{ org: string }>(
    sql`select current_setting('app.org_id', true) as org`,
  );

  return found(rows[0], 'note').org;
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
  input: { subject: NoteSubject; body: string; important?: boolean },
): Promise<Note> => {
  const record = await subjectOf(tx, input.subject);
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

/** A note to change or remove, locked, with its subject's record. */
export const lockNote = async (tx: Tx, id: string) => {
  const [row] = await tx.select(noteColumns).from(notes).where(eq(notes.id, id)).for('update');
  const note = noteOf(found(row, 'note'));

  return { note, record: await subjectOf(tx, note.subject) };
};

export const changeNote = async (
  tx: Tx,
  member: PluginMember,
  id: string,
  change: { body?: string; important?: boolean },
): Promise<Note> => {
  const { note, record } = await lockNote(tx, id);

  const [saved] = await tx
    .update(notes)
    .set({ ...change, updatedBy: member.userId })
    .where(eq(notes.id, id))
    .returning(noteColumns);

  const after = noteOf(found(saved, 'note'));

  const changes = Object.fromEntries(
    (['body', 'important'] as const)
      .filter((field) => note[field] !== after[field])
      .map((field) => [field, { from: note[field], to: after[field] }]),
  );

  await audit(tx, member, member.orgId, record, 'changed', { note: id, ...changes });

  return after;
};

export const removeNote = async (tx: Tx, member: PluginMember, id: string) => {
  const { note, record } = await lockNote(tx, id);

  await tx.delete(notes).where(eq(notes.id, id));
  await audit(tx, member, member.orgId, record, 'removed', { note: id, body: note.body });

  return { id };
};

/** The notes of each subject, important first, then the latest change first. */
export const notesOf = async (tx: Tx, subjects: NoteSubject[]) => {
  const rows = await tx
    .select(noteColumns)
    .from(notes)
    .where(
      or(
        ...subjects.map((one) => and(eq(notes.subjectType, one.type), eq(notes.subjectId, one.id))),
      ),
    )
    .orderBy(desc(notes.important), desc(notes.updatedAt), desc(notes.id));

  return (subject: NoteSubject) =>
    rows
      .filter((row) => row.subjectType === subject.type && row.subjectId === subject.id)
      .map(noteOf);
};
