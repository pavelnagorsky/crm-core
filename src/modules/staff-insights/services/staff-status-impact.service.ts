import { Injectable } from '@nestjs/common';
import { AccessService } from '../../access/services/access.service.js';
import { BillingFacade } from '../../billing/billing.facade.js';
import { UsageResource } from '../../billing/enums/usage-resource.enum.js';
import { StaffBookingHistoryService } from '../../bookings/aggregates/services/staff-booking-history.service.js';
import { LocationService } from '../../location/services/location.service.js';
import { LoyaltySellerHistoryService } from '../../loyalty/services/loyalty-seller-history.service.js';
import { StaffSalesHistoryService } from '../../orders/aggregates/services/staff-sales-history.service.js';
import { PayrollFacade } from '../../payroll/payroll.facade.js';
import { ReviewsFacade } from '../../reviews/reviews.facade.js';
import { shiftsRemovedFromDay } from '../../staff/rules/staff-schedule-ending.rules.js';
import { StaffSeatsService } from '../../staff/services/staff-seats.service.js';
import { StaffService } from '../../staff/services/staff.service.js';
import { StaffStatusImpact } from '../interfaces/staff-status-impact.interface.js';

/**
 * What a deactivation, a deletion or an activation of a staff member would do. Read-only: the
 * operations themselves stay in `StaffService`. Each owner answers for its own tables.
 */
@Injectable()
export class StaffStatusImpactService {
  constructor(
    private readonly staff: StaffService,
    private readonly locations: LocationService,
    private readonly access: AccessService,
    private readonly billing: BillingFacade,
    private readonly bookings: StaffBookingHistoryService,
    private readonly payroll: PayrollFacade,
    private readonly sales: StaffSalesHistoryService,
    private readonly loyalty: LoyaltySellerHistoryService,
    private readonly reviews: ReviewsFacade,
    private readonly staffSeats: StaffSeatsService,
  ) {}

  async get(
    locationId: string,
    staffId: string,
    now = new Date(),
  ): Promise<StaffStatusImpact> {
    const member = await this.staff.findWithServiceCountInLocation(
      locationId,
      staffId,
    );
    const { brandId, timezone } =
      await this.locations.getBookingSettings(locationId);
    const [
      futureBookings,
      keepsOwnerOrAdminRole,
      bookedBefore,
      paidBefore,
      soldProducts,
      soldLoyalty,
      reviewed,
      seats,
    ] = await Promise.all([
      this.bookings.countFuture(staffId, now),
      member.userId
        ? this.access.keepsManagementRole(brandId, locationId, member.userId)
        : false,
      this.bookings.hasHistory(staffId),
      this.payroll.staffHasHistory(staffId),
      this.sales.hasSales(staffId),
      this.loyalty.hasSold(staffId),
      this.reviews.staffHasReviews(staffId),
      this.seats(brandId),
    ]);
    return {
      futureBookings,
      shiftsRemovedFrom: shiftsRemovedFromDay(now, timezone),
      hasLogin: member.userId !== null,
      keepsOwnerOrAdminRole,
      deletable: !(
        bookedBefore ||
        paidBefore ||
        soldProducts ||
        soldLoyalty ||
        reviewed
      ),
      seats,
    };
  }

  private async seats(brandId: string): Promise<StaffStatusImpact['seats']> {
    const limit = await this.billing.usageLimit(brandId, UsageResource.STAFF);
    if (limit === null) return null;
    return { used: await this.staffSeats.countActiveSeats(brandId), limit };
  }
}
