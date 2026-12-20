import { Injectable } from '@nestjs/common';
import { TimeUtils } from '../../../shared/time/time.utils.js';
import { BillingFacade } from '../../billing/billing.facade.js';
import { BookingsFacade } from '../../bookings/bookings.facade.js';
import { GroupSessionsFacade } from '../../group-sessions/group-sessions.facade.js';
import { InventoryFacade } from '../../inventory/inventory.facade.js';
import { LocationService } from '../../location/services/location.service.js';
import { LoyaltyFacade } from '../../loyalty/loyalty.facade.js';
import { ReviewsFacade } from '../../reviews/reviews.facade.js';
import { SmsConnectionFacade } from '../../sms-connection/sms-connection.facade.js';
import { StaffService } from '../../staff/services/staff.service.js';
import { AttentionItemDto } from '../dto/attention-item.dto.js';
import { AttentionKind } from '../enums/attention-kind.enum.js';
import { AttentionScope } from '../interfaces/attention-scope.interface.js';

@Injectable()
export class OverviewAttentionService {
  constructor(
    private readonly bookings: BookingsFacade,
    private readonly sms: SmsConnectionFacade,
    private readonly reviews: ReviewsFacade,
    private readonly inventory: InventoryFacade,
    private readonly staff: StaffService,
    private readonly loyalty: LoyaltyFacade,
    private readonly billing: BillingFacade,
    private readonly locations: LocationService,
    private readonly groupSessions: GroupSessionsFacade,
  ) {}

  async attention(
    locationId: string,
    scope: AttentionScope,
    now = new Date(),
  ): Promise<AttentionItemDto[]> {
    const location = await this.locations.findById(locationId);
    const day = TimeUtils.zonedDateStr(now, location.timezone);
    const dayStart = TimeUtils.zonedDateStart(day, location.timezone);
    const items: AttentionItemDto[] = [];
    if (scope.booking) {
      const requests = await this.bookings.pendingRequests(
        locationId,
        dayStart,
        now,
      );
      if (requests.count)
        items.push({
          kind: AttentionKind.REQUESTS_PENDING,
          count: requests.count,
          overdueCount: requests.overdueCount,
        });
    }
    if (scope.groupSession) {
      const { count, first } = await this.groupSessions.attention(
        locationId,
        location.timezone,
        now,
      );
      if (first)
        items.push({
          kind: AttentionKind.GROUP_SESSION_STAFF,
          count,
          groupSessionId: first.sessionId,
          title: first.serviceTitle,
          staffName: first.staffName,
          startAt: first.startAt.toISOString(),
          staffProblem: first.problem,
        });
    }
    if (scope.locationSettings) {
      const health = await this.sms.health(locationId);
      if (health.serviceFailed)
        items.push({ kind: AttentionKind.SMS_SERVICE_FAILED, count: 1 });
      if (health.lowBalance)
        items.push({ kind: AttentionKind.SMS_BALANCE_LOW, count: 1 });
    }
    if (scope.review) {
      const unanswered = await this.reviews.unanswered(locationId);
      if (unanswered.count)
        items.push({
          kind: AttentionKind.REVIEWS_UNANSWERED,
          count: unanswered.count,
          ...(unanswered.latest ?? {}),
        });
    }
    if (scope.inventory) {
      const stock = await this.inventory.lowStock(locationId);
      if (stock.count && stock.first)
        items.push({
          kind: AttentionKind.LOW_STOCK,
          count: stock.count,
          title: stock.first.name,
          quantity: stock.first.quantity,
          unit: stock.first.unit,
        });
    }
    if (scope.staff) {
      const count = await this.staff.endingSchedules(locationId, day, 7);
      if (count) items.push({ kind: AttentionKind.SCHEDULE_ENDING, count });
    }
    if (scope.loyalty) {
      const { certificates, abonements } = await this.loyalty.expiringCounts(
        location.brandId,
        now,
      );
      if (certificates || abonements)
        items.push({
          kind: AttentionKind.LOYALTY_EXPIRING,
          count: certificates + abonements,
          certificates,
          abonements,
        });
    }
    if (scope.billing) {
      const ending = await this.billing.endingNotice(location.brandId, now);
      if (ending)
        items.push({
          kind: AttentionKind.SUBSCRIPTION_ENDING,
          count: 1,
          endsAt: ending.endsAt.toISOString(),
        });
    }
    return items;
  }
}
