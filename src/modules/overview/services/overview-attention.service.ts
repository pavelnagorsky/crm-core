import { Injectable } from '@nestjs/common';
import { SmsConnectionStatus } from '@prisma/client';
import { TimeUtils } from '../../../shared/time/time.utils.js';
import { BillingFacade } from '../../billing/billing.facade.js';
import { BookingPagesService } from '../../booking-channels/services/booking-pages.service.js';
import { BookingsFacade } from '../../bookings/bookings.facade.js';
import { ClientsService } from '../../clients/services/clients.service.js';
import { InventoryFacade } from '../../inventory/inventory.facade.js';
import { LocationService } from '../../location/services/location.service.js';
import { LoyaltyFacade } from '../../loyalty/loyalty.facade.js';
import { ReviewsFacade } from '../../reviews/reviews.facade.js';
import { ServiceCatalogFacade } from '../../services/catalog/service-catalog.facade.js';
import { SmsConnectionFacade } from '../../sms-connection/sms-connection.facade.js';
import { StaffService } from '../../staff/services/staff.service.js';
import { AttentionItemDto } from '../dto/attention-item.dto.js';
import { LocationSetupDto } from '../dto/location-setup.dto.js';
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
    private readonly catalog: ServiceCatalogFacade,
    private readonly bookingPages: BookingPagesService,
    private readonly clients: ClientsService,
    private readonly locations: LocationService,
  ) {}

  async attention(locationId: string, scope: AttentionScope, now = new Date()): Promise<AttentionItemDto[]> {
    const location = await this.locations.findById(locationId);
    const day = TimeUtils.zonedDateStr(now, location.timezone);
    const dayStart = TimeUtils.zonedDateStart(day, location.timezone);
    const items: AttentionItemDto[] = [];
    if (scope.booking) {
      const requests = await this.bookings.pendingRequests(locationId, dayStart, now);
      if (requests.count)
        items.push({
          kind: AttentionKind.REQUESTS_PENDING,
          count: requests.count,
          overdueCount: requests.overdueCount,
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
        items.push({ kind: AttentionKind.LOYALTY_EXPIRING, count: certificates + abonements, certificates, abonements });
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

  async setup(locationId: string, includeSms: boolean, now = new Date()): Promise<LocationSetupDto> {
    const location = await this.locations.findById(locationId);
    const today = TimeUtils.zonedDateStr(now, location.timezone);
    const [catalog, staffCount, hasSchedule, bookingPagePublished, smsHealth, clientsImported] =
      await Promise.all([
        this.catalog.catalogCounts(locationId),
        this.staff.countActive(locationId),
        this.staff.hasShiftsFrom(locationId, today),
        this.bookingPages.hasPublished(locationId),
        includeSms ? this.sms.health(locationId) : Promise.resolve(null),
        this.clients.hasImported(location.brandId),
      ]);
    const smsConnected = smsHealth
      ? smsHealth.status === SmsConnectionStatus.ACTIVE
      : null;
    return {
      servicesCount: catalog.servicesCount,
      categoriesCount: catalog.categoriesCount,
      staffCount,
      hasSchedule,
      bookingPagePublished,
      smsConnected,
      clientsImported,
      complete:
        catalog.servicesCount > 0 &&
        staffCount > 0 &&
        hasSchedule &&
        bookingPagePublished &&
        clientsImported &&
        (smsConnected === null || smsConnected),
    };
  }
}
