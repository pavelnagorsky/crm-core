import { HttpStatus, Injectable } from '@nestjs/common';
import { BookingVisibility } from '@prisma/client';
import { AppException } from '../../../shared/exceptions/app.exception.js';
import { ErrorCode } from '../../../shared/validation/error-codes.enum.js';
import { LocationService } from '../../location/services/location.service.js';
import { ServiceCatalogFacade } from '../../services/catalog/service-catalog.facade.js';
import { BookingChannelStatus } from '../enums/booking-channel-status.enum.js';
import { TimeUtils } from '../../../shared/time/time.utils.js';
import { StaffService } from '../../staff/services/staff.service.js';

export function publishedAtFor(status: BookingChannelStatus): Date | null {
  return status === BookingChannelStatus.PUBLISHED ? new Date() : null;
}

@Injectable()
export class BookingChannelPublishService {
  constructor(
    private readonly locationService: LocationService,
    private readonly serviceCatalog: ServiceCatalogFacade,
    private readonly staff: StaffService,
  ) {}

  async assertTransition(
    locationId: string,
    current: BookingChannelStatus,
    next: BookingChannelStatus,
  ): Promise<void> {
    if (current === next) {
      throw new AppException(
        ErrorCode.BOOKING_CHANNEL_STATUS_ALREADY_SET,
        HttpStatus.CONFLICT,
      );
    }
    if (next === BookingChannelStatus.PUBLISHED)
      await this.assertCanPublish(locationId);
  }

  private async assertCanPublish(locationId: string): Promise<void> {
    const location = await this.locationService.findById(locationId);
    if (location.bookingVisibility === BookingVisibility.PRIVATE) {
      throw new AppException(
        ErrorCode.BOOKING_CHANNEL_CLOSED,
        HttpStatus.CONFLICT,
      );
    }
    const bookable =
      await this.serviceCatalog.countBookableServices(locationId);
    if (bookable === 0) {
      throw new AppException(
        ErrorCode.BOOKING_CHANNEL_NOT_BOOKABLE,
        HttpStatus.CONFLICT,
      );
    }
    // Without shifts the page offers no free time (docs/onboarding-plan.md).
    const today = TimeUtils.zonedDateStr(new Date(), location.timezone);
    if (!(await this.staff.hasShiftsFrom(locationId, today))) {
      throw new AppException(
        ErrorCode.BOOKING_CHANNEL_NO_SCHEDULE,
        HttpStatus.CONFLICT,
      );
    }
  }
}
