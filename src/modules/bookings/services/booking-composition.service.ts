import { HttpStatus, Injectable } from '@nestjs/common';
import { AppException } from '../../../shared/exceptions/app.exception.js';
import { ErrorCode } from '../../../shared/validation/error-codes.enum.js';
import { LineTiming } from '../../calendar/interfaces/line-timing.interface.js';
import { ServiceCatalogFacade } from '../../services/catalog/service-catalog.facade.js';
import { ServiceLineTiming } from '../../services/catalog/interfaces/service-line-timing.interface.js';
import { ServiceDuration } from '../../services/interfaces/service-duration.interface.js';
import { StaffService } from '../../staff/services/staff.service.js';
import { AddBookingItemDto } from '../dto/add-booking-item.dto.js';
import { BookingWithItems } from '../interfaces/booking-with-items.interface.js';
import {
  addedItemStaffId,
  BookingComposition,
  ComposedAddition,
  composeBookingItems,
} from '../rules/booking-composition.rules.js';
import { chosenDurations, lineDuration } from '../rules/line-duration.rules.js';

type Item = BookingWithItems['items'][number];

/**
 * The services of a booking after an edit adds and removes some (R13) or gives a line a new
 * length, for the edit and for the slots of the edit window. Read-only: the added services come
 * from the active catalog with the staff who perform them; nothing is locked or written.
 */
@Injectable()
export class BookingCompositionService {
  constructor(
    private readonly catalog: ServiceCatalogFacade,
    private readonly staff: StaffService,
  ) {}

  /** `itemDurations`: new lengths of saved hourly lines (cabinet, any multiple of 5). */
  async plan(
    old: BookingWithItems,
    addItems: readonly AddBookingItemDto[],
    removeItemIds: readonly string[],
    itemDurations: readonly { itemId: string; minutes: number }[] = [],
  ): Promise<BookingComposition> {
    const [services, saved] = await Promise.all([
      this.catalog
        .resolveServicesForBooking(old.locationId, [
          ...new Set(addItems.map((item) => item.serviceId)),
        ])
        .then(
          (found) => new Map(found.map((service) => [service.id, service])),
        ),
      this.lineServices(old.locationId, old.items),
    ]);
    const additions = await Promise.all(
      addItems.map((item) =>
        this.addition(old, removeItemIds, item, services.get(item.serviceId)),
      ),
    );
    const chosen = chosenDurations(
      new Map(old.items.map((item) => [item.id, saved.get(item.serviceId)!])),
      itemDurations.map((entry) => ({
        key: entry.itemId,
        minutes: entry.minutes,
      })),
      'cabinet',
    );
    const durations = new Map(
      [...chosen].filter(
        ([id, minutes]) =>
          old.items.find((item) => item.id === id)!.serviceDuration !== minutes,
      ),
    );
    return composeBookingItems(old, removeItemIds, additions, {
      timings: this.timingsOf(old, saved),
      durations,
    });
  }

  /**
   * The service and buffer of every line of a saved booking, to lay its ends again at a new
   * time (docs/resources-rental-tech.md, 5.1): the buffer is not stored. Null for every line of
   * a custom time booking: it keeps its own interval.
   */
  async timings(
    booking: Pick<BookingWithItems, 'locationId' | 'isCustomTime'> & {
      items: readonly Pick<Item, 'id' | 'serviceId' | 'serviceDuration'>[];
    },
  ): Promise<Map<string, LineTiming | null>> {
    if (booking.isCustomTime)
      return new Map(booking.items.map((item) => [item.id, null]));
    return this.timingsOf(
      booking,
      await this.lineServices(booking.locationId, booking.items),
    );
  }

  private timingsOf(
    booking: Pick<BookingWithItems, 'isCustomTime'> & {
      items: readonly Pick<Item, 'id' | 'serviceId' | 'serviceDuration'>[];
    },
    services: ReadonlyMap<string, ServiceLineTiming>,
  ): Map<string, LineTiming | null> {
    return new Map(
      booking.items.map((item) => [
        item.id,
        booking.isCustomTime
          ? null
          : {
              serviceMinutes: item.serviceDuration,
              bufferMinutes: services.get(item.serviceId)!.bufferMinutes,
            },
      ]),
    );
  }

  /** The services of saved lines, whatever their status now: their length rules and buffer. */
  async lineServices(
    locationId: string,
    items: readonly Pick<Item, 'serviceId'>[],
  ): Promise<Map<string, ServiceLineTiming>> {
    const found = await this.catalog.findLineTimings(
      locationId,
      items.map((item) => item.serviceId),
    );
    return new Map(found.map((service) => [service.id, service]));
  }

  private async addition(
    old: BookingWithItems,
    removeItemIds: readonly string[],
    item: AddBookingItemDto,
    service:
      | (ServiceDuration & {
          id: string;
          title: string;
          bufferMinutes: number;
        })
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
        durationMode: service.durationMode,
        durationMinutes: lineDuration(service, item.durationMinutes, 'cabinet'),
        bufferMinutes: service.bufferMinutes,
      },
      staffId,
      staffName: staff.name,
      staffKind: staff.kind,
    };
  }
}
