import { Injectable } from '@nestjs/common';
import { GroupSession } from '@prisma/client';
import { randomUUID } from 'node:crypto';
import { DatabaseService } from '../../../../database/database.service.js';
import { requireTransaction } from '../../../../shared/database/transactions/transaction-context.js';
import { TimeUtils } from '../../../../shared/time/time.utils.js';
import { SessionBatch } from '../../interfaces/session-batch.interface.js';
import { SessionDraft } from '../../interfaces/session-draft.interface.js';

/** Inserts sessions; a day of a series that already has a session (cancelled too) is left alone. */
@Injectable()
export class GroupSessionStore {
  constructor(private readonly db: DatabaseService) {}

  async insert(
    batch: SessionBatch,
    drafts: readonly SessionDraft[],
  ): Promise<GroupSession[]> {
    requireTransaction();
    if (drafts.length === 0) return [];
    const ids = drafts.map(() => randomUUID());
    await this.db.groupSession.createMany({
      data: drafts.map(({ seriesDate, ...draft }, index) => ({
        ...batch,
        ...draft,
        id: ids[index],
        seriesDate: seriesDate ? TimeUtils.dateOnly(seriesDate) : null,
      })),
      skipDuplicates: true,
    });
    return this.db.groupSession.findMany({
      where: { id: { in: ids } },
      orderBy: { startAt: 'asc' },
    });
  }
}
