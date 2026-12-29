import { Injectable } from '@nestjs/common';
import { DatabaseService } from '../../../database/database.service.js';
import { requireTransaction } from '../../../shared/database/transactions/transaction-context.js';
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
  constructor(
    private readonly publisher: DomainEventPublisher,
    private readonly db: DatabaseService,
  ) {}

  /** After one more request was used, inside its transaction. */
  async requestsUsed(
    { brandId, feature }: AiScope,
    { used, limit, period, renewsOn }: Requests,
  ): Promise<void> {
    requireTransaction();
    const kind = requestsNotice(used, limit);
    if (!kind) return;
    const { count } = await this.db.aiNotice.createMany({
      data: [{ brandId, feature, kind, subject: `${period}:${limit}` }],
      skipDuplicates: true,
    });
    if (!count) return;
    await this.publisher.publish(AiNoticeDue, {
      brandId,
      actor: SYSTEM_ACTOR,
      subject: { type: 'brand', id: brandId },
      data: { feature, kind, requests: { used, limit, renewsOn } },
    });
  }
}
