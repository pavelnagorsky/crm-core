import { HttpStatus, Injectable } from '@nestjs/common';
import { GroupSession, GroupSessionStatus, Prisma } from '@prisma/client';
import { requireTransaction } from '../../../../shared/database/transactions/transaction-context.js';
import { DatabaseService } from '../../../../database/database.service.js';
import { AppException } from '../../../../shared/exceptions/app.exception.js';
import { ErrorCode } from '../../../../shared/validation/error-codes.enum.js';
import { GroupSessionScope } from '../../enums/group-session-scope.enum.js';
import { SessionScopeRows } from '../../interfaces/session-scope-rows.interface.js';

/**
 * Rows of sessions under their locks, step 3a of the lock order (CLAUDE.md): the series, then the
 * sessions by start time and id.
 */
@Injectable()
export class GroupSessionLocks {
  constructor(private readonly db: DatabaseService) {}

  /** Locks these sessions and reads them again; a missing one is simply absent. */
  async lockSessions(ids: readonly string[]): Promise<GroupSession[]> {
    requireTransaction();
    if (ids.length === 0) return [];
    await this.db
      .$queryRaw`SELECT "id" FROM "GroupSession" WHERE "id" IN (${Prisma.join([...ids])}) ORDER BY "startAt", "id" FOR UPDATE`;
    return this.db.groupSession.findMany({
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
    locationId: string,
    sessionId: string,
    scope: GroupSessionScope,
    expectedVersion: number,
    now: Date,
  ): Promise<SessionScopeRows> {
    requireTransaction();
    const seriesId = await this.scopeSeriesId(locationId, sessionId, scope);
    if (seriesId)
      await this.db
        .$queryRaw`SELECT "id" FROM "GroupSeries" WHERE "id" = ${seriesId} FOR UPDATE`;
    const ids = seriesId
      ? (
          await this.db.groupSession.findMany({
            where: {
              seriesId,
              OR: [{ id: sessionId }, { startAt: { gt: now } }],
            },
            select: { id: true },
          })
        ).map((session) => session.id)
      : [sessionId];
    const locked = await this.lockSessions(ids);
    const session = locked.find((item) => item.id === sessionId)!;
    if (session.version !== expectedVersion)
      throw new AppException(
        ErrorCode.GROUP_SESSION_CONCURRENT_UPDATE,
        HttpStatus.CONFLICT,
      );
    return this.scopeRows(session, locked, seriesId, now);
  }

  /** The same without locks and version, for a preview. */
  async readScope(
    locationId: string,
    sessionId: string,
    scope: GroupSessionScope,
    now: Date,
  ): Promise<SessionScopeRows> {
    const seriesId = await this.scopeSeriesId(locationId, sessionId, scope);
    const rows = await this.db.groupSession.findMany({
      where: seriesId ? { seriesId } : { id: sessionId },
      orderBy: [{ startAt: 'asc' }, { id: 'asc' }],
    });
    const session = rows.find((item) => item.id === sessionId)!;
    return this.scopeRows(session, rows, seriesId, now);
  }

  /** The series an action goes through; null for «this session». */
  private async scopeSeriesId(
    locationId: string,
    sessionId: string,
    scope: GroupSessionScope,
  ): Promise<string | null> {
    const session = await this.db.groupSession.findFirst({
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
        ? await this.db.groupSeries.findUnique({ where: { id: seriesId } })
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
