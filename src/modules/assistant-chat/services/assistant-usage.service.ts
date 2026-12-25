import { Injectable } from '@nestjs/common';
import { AiFeature } from '@prisma/client';
import { DatabaseService } from '../../../database/database.service.js';
import { AiAllowanceService } from '../../ai-allowance/services/ai-allowance.service.js';
import { BillingFacade } from '../../billing/billing.facade.js';
import { UserService } from '../../user/services/user.service.js';
import { AiPersonUsage, AiUsage } from '../interfaces/ai-usage.interface.js';

const NO_NAME = 'Без имени';
const feature = AiFeature.TEAM_ASSISTANT;

/** How much a business uses the AI of its team, for its owners. */
@Injectable()
export class AssistantUsageService {
  constructor(
    private readonly db: DatabaseService,
    private readonly billing: BillingFacade,
    private readonly allowance: AiAllowanceService,
    private readonly users: UserService,
  ) {}

  async ofBrand(brandId: string, now = new Date()): Promise<AiUsage> {
    const access = await this.billing.aiAccess(brandId, feature, now);
    if (!access.on) return { feature, requests: null, people: [] };
    const { period, limit, isOwnLimit, renewsOn } = access;
    const [used, people] = await Promise.all([
      this.allowance.used({ brandId, feature }, period),
      this.people(brandId, period),
    ]);
    return { feature, requests: { used, limit, isOwnLimit, renewsOn }, people };
  }

  private async people(
    brandId: string,
    period: string,
  ): Promise<AiPersonUsage[]> {
    const rows = await this.db.assistantRequest.groupBy({
      by: ['userId'],
      where: { brandId, period },
      _count: { _all: true },
      orderBy: { _count: { userId: 'desc' } },
    });
    const names = new Map(
      (
        await this.users.findAccessParticipants(rows.map((row) => row.userId))
      ).map((user) => [
        user.id,
        [user.firstName, user.lastName].filter(Boolean).join(' '),
      ]),
    );
    return rows.map(({ userId, _count }) => ({
      userId,
      name: names.get(userId) || NO_NAME,
      requests: _count._all,
    }));
  }
}
