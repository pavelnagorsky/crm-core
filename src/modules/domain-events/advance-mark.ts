/**
 * A mark of an irreversible action: "the subscriber has done everything up to this version of the
 * subject". The mark is a row of the module that owns it, with a version column; this is the only
 * way to change it, so it moves forward only and the events of one subject can be handled in any
 * order: an older event never takes the mark back.
 *
 * Call it in the transaction of the effect, after `withSubjectLock`:
 *
 *   const moved = await advanceMark({
 *     create: () => this.db.thing.createMany({ data: [{ id, version, ...state }], skipDuplicates: true }),
 *     overwriteIfOlder: () => this.db.thing.updateMany({
 *       where: { id, OR: [{ version: null }, { version: { lt: version } }] },
 *       data: { version, ...state },
 *     }),
 *   });
 *
 * Both statements run in the database as they are; nothing is read and compared in code. True when
 * the mark moved (created or overwritten), false when it was at this version or later already.
 */
export async function advanceMark(statements: {
  /** Inserts the mark; `count` 0 when the row exists (`skipDuplicates`). */
  create: () => Promise<{ count: number }>;
  /** Overwrites the mark only where the stored version is lower than the new one (in the `where`). */
  overwriteIfOlder: () => Promise<{ count: number }>;
}): Promise<boolean> {
  if ((await statements.create()).count > 0) return true;
  return (await statements.overwriteIfOlder()).count > 0;
}
