import { NotFoundException } from '@nestjs/common';
import { PrismaClient } from '@prisma/client';
import { PgBoss } from 'pg-boss';
import { DomainEventReplayResult } from './interfaces/domain-event-replay-result.interface.js';
import { toMessage } from './services/domain-event-relay.service.js';

/**
 * Hands a kept event to its subscribers again: to one subscriber queue when `queue` is given (the
 * usual case, after its job went to the dead-letter queue), otherwise to every subscriber of the
 * type. Subscribers that claim events in the inbox skip an event they already handled.
 */
export async function replayDomainEvent(
  db: Pick<PrismaClient, 'domainEvent'>,
  boss: Pick<PgBoss, 'publish' | 'send' | 'getQueue'>,
  eventId: string,
  queue?: string,
): Promise<DomainEventReplayResult> {
  const row = await db.domainEvent.findUnique({ where: { id: eventId } });
  if (!row) throw new NotFoundException(`Domain event ${eventId} not found`);
  const message = toMessage(row);
  if (!queue) {
    await boss.publish(row.type, message);
    return { eventId, type: row.type, queue: null };
  }
  if (!(await boss.getQueue(queue)))
    throw new NotFoundException(`Queue ${queue} not found`);
  await boss.send(queue, message);
  return { eventId, type: row.type, queue };
}
