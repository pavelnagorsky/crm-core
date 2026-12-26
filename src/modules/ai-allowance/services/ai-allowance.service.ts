import { HttpStatus, Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { DatabaseService } from '../../../database/database.service.js';
import { AppException } from '../../../shared/exceptions/app.exception.js';
import { ErrorCode } from '../../../shared/validation/error-codes.enum.js';
import { hasGlobalPermission } from '../../access/utils/has-global-permission.js';
import { TokenPayloadDto } from '../../auth/dto/token-payload.dto.js';
import { PlanAiFeature } from '../../billing/interfaces/plan-ai-feature.type.js';
import { BillingFacade } from '../../billing/billing.facade.js';
import { AiAllowance } from '../interfaces/ai-allowance.interface.js';
import { AiScope } from '../interfaces/ai-scope.interface.js';
import { AiNoticesService } from './ai-notices.service.js';
import { AiSettings } from './ai-settings.service.js';
import { AiSpendingService } from './ai-spending.service.js';

type Person = Pick<TokenPayloadDto, 'permissions'>;

/** An administrator of Klendo asks in any business: nothing is counted against it. */
const isUncounted = ({ permissions }: Person) =>
  hasGlobalPermission(permissions);

const OFF: AiAllowance = { on: false, allowance: null };
const aiOff = (brandId: string) =>
  new AppException(ErrorCode.AI_OFF, HttpStatus.PAYMENT_REQUIRED, { brandId });

/**
 * Whether a business may ask a feature of the AI that comes with its plan, how much is left, one request taken and given
 * back. The counter itself is the same for every feature. Owns AiAllowanceUse.
 */
@Injectable()
export class AiAllowanceService {
  constructor(
    private readonly db: DatabaseService,
    private readonly billing: BillingFacade,
    private readonly settings: AiSettings,
    private readonly notices: AiNoticesService,
    private readonly spending: AiSpendingService,
  ) {}

  /** For screens and buttons. */
  async view(
    person: Person,
    scope: AiScope<PlanAiFeature>,
    now = new Date(),
  ): Promise<AiAllowance> {
    if (!this.settings.enabled) return OFF;
    if (isUncounted(person)) return { on: true, allowance: null };
    const access = await this.billing.aiAccess(
      scope.brandId,
      scope.feature,
      now,
    );
    if (!access.on) return OFF;
    const { period, limit, renewsOn } = access;
    const used = await this.used(scope, period);
    return { on: true, allowance: { used, limit, renewsOn } };
  }

  /** Requests counted in a period of the business. */
  async used(
    { brandId, feature }: AiScope,
    period: string,
    tx: Prisma.TransactionClient = this.db,
  ): Promise<number> {
    const row = await tx.aiAllowanceUse.findUnique({
      where: { brandId_feature_period: { brandId, feature, period } },
      select: { used: true },
    });
    return row?.used ?? 0;
  }

  async usedByPeriod(
    { brandId, feature }: AiScope,
    periods: string[],
  ): Promise<Map<string, number>> {
    const rows = await this.db.aiAllowanceUse.findMany({
      where: { brandId, feature, period: { in: periods } },
      select: { period: true, used: true },
    });
    return new Map(rows.map(({ period, used }) => [period, used]));
  }

  /**
   * The only way to the model. Lets one request in, inside the caller's transaction, and names the period it is counted
   * in; null: not counted. A free one is not counted either, but the AI has to be on.
   */
  async take(
    person: Person,
    scope: AiScope<PlanAiFeature>,
    { free }: { free: boolean },
    tx: Prisma.TransactionClient,
    now = new Date(),
  ): Promise<string | null> {
    const { brandId, feature } = scope;
    if (!this.settings.enabled) throw aiOff(brandId);
    if (isUncounted(person)) return null;
    const access = await this.billing.aiAccess(brandId, feature, now);
    if (!access.on) throw aiOff(brandId);
    const { hasPaid } = access;
    if (await this.spending.isOver(feature, { hasPaid }, tx, now))
      throw new AppException(ErrorCode.AI_PAUSED, HttpStatus.TOO_MANY_REQUESTS);
    if (free) return null;
    const { period, limit, renewsOn } = access;
    const used = await this.takeOne(scope, period, limit, tx);
    if (used === null)
      throw new AppException(
        ErrorCode.AI_ALLOWANCE_OVER,
        HttpStatus.PAYMENT_REQUIRED,
        { brandId, limit, renewsOn },
      );
    await this.notices.requestsUsed(
      scope,
      { used, limit, period, renewsOn },
      tx,
    );
    return period;
  }

  /** One more of the period, however many ask at once; null: all of them are used. */
  async takeOne(
    { brandId, feature }: AiScope,
    period: string,
    limit: number,
    tx: Prisma.TransactionClient,
  ): Promise<number | null> {
    await tx.aiAllowanceUse.createMany({
      data: [{ brandId, feature, period }],
      skipDuplicates: true,
    });
    const [use] = await tx.aiAllowanceUse.updateManyAndReturn({
      where: { brandId, feature, period, used: { lt: limit } },
      data: { used: { increment: 1 } },
      select: { used: true },
    });
    return use?.used ?? null;
  }

  /** Several at once, by an administrator; never below zero. */
  async giveBack(
    { brandId, feature }: AiScope,
    period: string,
    count: number,
    tx: Prisma.TransactionClient,
  ): Promise<void> {
    const where = { brandId, feature, period };
    const { count: taken } = await tx.aiAllowanceUse.updateMany({
      where: { ...where, used: { gte: count } },
      data: { used: { decrement: count } },
    });
    if (!taken)
      await tx.aiAllowanceUse.updateMany({ where, data: { used: 0 } });
  }

  /** The request gave nothing. The caller makes sure it is given back once. */
  async release(
    { brandId, feature }: AiScope,
    period: string,
    tx: Prisma.TransactionClient,
  ): Promise<void> {
    await tx.aiAllowanceUse.updateMany({
      where: { brandId, feature, period, used: { gt: 0 } },
      data: { used: { decrement: 1 } },
    });
  }
}
