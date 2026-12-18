import { HttpStatus, Injectable } from '@nestjs/common';
import { AppException } from '../../../shared/exceptions/app.exception.js';
import { ErrorCode } from '../../../shared/validation/error-codes.enum.js';
import { ServiceCatalogFacade } from '../../services/catalog/service-catalog.facade.js';
import { StaffService } from '../../staff/services/staff.service.js';
import { AddBookingItemDto } from '../dto/add-booking-item.dto.js';
import { BookingWithItems } from '../interfaces/booking-with-items.interface.js';
import {
  addedItemStaffId,
  BookingComposition,
  ComposedAddition,
  composeBookingItems,
} from '../rules/booking-composition.rules.js';

/**
 * The services of a booking after an edit adds and removes some (R13), for the edit and for
 * the slots of the edit window. Read-only: the added services come from the active catalog
 * with the staff who perform them; nothing is locked or written.
 */
@Injectable()
export class BookingCompositionService {
  constructor(
    private readonly catalog: ServiceCatalogFacade,
    private readonly staff: StaffService,
  ) {}

  async plan(
    old: BookingWithItems,
    addItems: readonly AddBookingItemDto[],
    removeItemIds: readonly string[],
  ): Promise<BookingComposition> {
    const services = new Map(
      (
        await this.catalog.resolveServicesForBooking(old.locationId, [
          ...new Set(addItems.map((item) => item.serviceId)),
        ])
      ).map((service) => [service.id, service]),
    );
    const additions = await Promise.all(
      addItems.map((item) =>
        this.addition(old, removeItemIds, item, services.get(item.serviceId)),
      ),
    );
    return composeBookingItems(old, removeItemIds, additions);
  }

  private async addition(
    old: BookingWithItems,
    removeItemIds: readonly string[],
    item: AddBookingItemDto,
    service:
      | {
          id: string;
          title: string;
          durationMinutes: number;
          bufferMinutes: number;
        }
      | undefined,
  ): Promise<ComposedAddition> {
    if (!service)
      throw new AppException(
        ErrorCode.BOOKING_SERVICE_NOT_FOUND,
        HttpStatus.NOT_FOUND,
      );
    const staffId = addedItemStaffId(old, removeItemIds, item.staffId);
    const candidates = await this.staff.resolveStaffForService(
      old.locationId,
      service.id,
      staffId,
    );
    if (candidates.length === 0)
      throw new AppException(
        ErrorCode.BOOKING_STAFF_NOT_FOUND,
        HttpStatus.NOT_FOUND,
      );
    const staff = await this.staff.findById(staffId);
    return {
      service: {
        id: service.id,
        title: service.title,
        durationMinutes: service.durationMinutes,
        bufferMinutes: service.bufferMinutes,
      },
      staffId,
      staffName: staff.name,
      staffKind: staff.kind,
    };
  }
}
