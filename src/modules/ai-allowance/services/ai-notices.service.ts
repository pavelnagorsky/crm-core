import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { SYSTEM_ACTOR } from '../../domain-events/constants/system-actor.js';
import { DomainEventPublisher } from '../../domain-events/services/domain-event-publisher.service.js';
import { AiNoticeDue } from '../events/ai-allowance.events.js';
import { AiScope } from '../interfaces/ai-scope.interface.js';
import { requestsNotice } from '../rules/requests-notice.js';

interface Requests {
  used: number;
  limit: number;
  period: string;
  renewsOn: string | null;
}

/** Tells the owners that the requests to the AI run out, each thing once. Owns AiNotice. */
@Injectable()
export class AiNoticesService {
  constructor(private readonly publisher: DomainEventPublisher) {}

  /** After one more request was used, inside its transaction. */
  async requestsUsed(
    { brandId, feature }: AiScope,
    { used, limit, period, renewsOn }: Requests,
    tx: Prisma.TransactionClient,
  ): Promise<void> {
    const kind = requestsNotice(used, limit);
    if (!kind) return;
    const { count } = await tx.aiNotice.createMany({
      data: [{ brandId, feature, kind, subject: `${period}:${limit}` }],
      skipDuplicates: true,
    });
    if (!count) return;
    await this.publisher.publish(tx, AiNoticeDue, {
      brandId,
      actor: SYSTEM_ACTOR,
      subject: { type: 'brand', id: brandId },
      data: { feature, kind, requests: { used, limit, renewsOn } },
    });
  }
}
