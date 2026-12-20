import { HttpStatus, Injectable } from '@nestjs/common';
import { GroupSession, GroupSessionStatus, Prisma } from '@prisma/client';
import { DatabaseService } from '../../../../database/database.service.js';
import { AppException } from '../../../../shared/exceptions/app.exception.js';
import { ErrorCode } from '../../../../shared/validation/error-codes.enum.js';
import { GroupSessionScope } from '../../enums/group-session-scope.enum.js';
import { SessionScopeRows } from '../../interfaces/session-scope-rows.interface.js';

type Tx = Prisma.TransactionClient;

/**
 * Rows of sessions under their locks, step 3a of the lock order (CLAUDE.md): the series, then the
 * sessions by start time and id.
 */
@Injectable()
export class GroupSessionLocks {
  constructor(private readonly db: DatabaseService) {}

  /** Locks these sessions and reads them again; a missing one is simply absent. */
  async lockSessions(tx: Tx, ids: readonly string[]): Promise<GroupSession[]> {
    if (ids.length === 0) return [];
    await tx.$queryRaw`SELECT "id" FROM "GroupSession" WHERE "id" IN (${Prisma.join([...ids])}) ORDER BY "startAt", "id" FOR UPDATE`;
    return tx.groupSession.findMany({
      where: { id: { in: [...ids] } },
      orderBy: [{ startAt: 'asc' }, { id: 'asc' }],
    });
  }

  /**
   * What an edit or a cancellation takes, locked. 404 GROUP_SESSION_NOT_FOUND, 409
   * GROUP_SESSION_CONCURRENT_UPDATE when the session is not the one on the screen, 409
   * GROUP_SESSION_CLOSED when it was cancelled or has started.
   */
  async lockScope(
    tx: Tx,
    locationId: string,
    sessionId: string,
    scope: GroupSessionScope,
    expectedVersion: number,
    now: Date,
  ): Promise<SessionScopeRows> {
    const seriesId = await this.scopeSeriesId(tx, locationId, sessionId, scope);
    if (seriesId)
      await tx.$queryRaw`SELECT "id" FROM "GroupSeries" WHERE "id" = ${seriesId} FOR UPDATE`;
    const ids = seriesId
      ? (
          await tx.groupSession.findMany({
            where: {
              seriesId,
              OR: [{ id: sessionId }, { startAt: { gt: now } }],
            },
            select: { id: true },
          })
        ).map((session) => session.id)
      : [sessionId];
    const locked = await this.lockSessions(tx, ids);
    const session = locked.find((item) => item.id === sessionId)!;
    if (session.version !== expectedVersion)
      throw new AppException(
        ErrorCode.GROUP_SESSION_CONCURRENT_UPDATE,
        HttpStatus.CONFLICT,
      );
    return this.scopeRows(tx, session, locked, seriesId, now);
  }

  /** The same without locks and version, for a preview. */
  async readScope(
    locationId: string,
    sessionId: string,
    scope: GroupSessionScope,
    now: Date,
  ): Promise<SessionScopeRows> {
    const seriesId = await this.scopeSeriesId(
      this.db,
      locationId,
      sessionId,
      scope,
    );
    const rows = await this.db.groupSession.findMany({
      where: seriesId ? { seriesId } : { id: sessionId },
      orderBy: [{ startAt: 'asc' }, { id: 'asc' }],
    });
    const session = rows.find((item) => item.id === sessionId)!;
    return this.scopeRows(this.db, session, rows, seriesId, now);
  }

  /** The series an action goes through; null for «this session». */
  private async scopeSeriesId(
    db: Tx,
    locationId: string,
    sessionId: string,
    scope: GroupSessionScope,
  ): Promise<string | null> {
    const session = await db.groupSession.findFirst({
      where: { id: sessionId, locationId },
      select: { seriesId: true },
    });
    if (!session)
      throw new AppException(
        ErrorCode.GROUP_SESSION_NOT_FOUND,
        HttpStatus.NOT_FOUND,
      );
    if (scope === GroupSessionScope.THIS) return null;
    if (!session.seriesId)
      throw new AppException(ErrorCode.GROUP_SERIES_RULE_INVALID);
    return session.seriesId;
  }

  private async scopeRows(
    db: Tx,
    session: GroupSession,
    rows: readonly GroupSession[],
    seriesId: string | null,
    now: Date,
  ): Promise<SessionScopeRows> {
    if (!isOpen(session, now))
      throw new AppException(
        ErrorCode.GROUP_SESSION_CLOSED,
        HttpStatus.CONFLICT,
      );
    return {
      session,
      series: seriesId
        ? await db.groupSeries.findUnique({ where: { id: seriesId } })
        : null,
      sessions: rows.filter(
        (item) => item.startAt >= session.startAt && isOpen(item, now),
      ),
    };
  }
}

function isOpen(session: GroupSession, now: Date): boolean {
  return (
    session.status === GroupSessionStatus.SCHEDULED && session.startAt > now
  );
}
