import { Injectable } from '@nestjs/common';
import { BookingStatus } from '@prisma/client';
import { AccessService } from '../../access/services/access.service.js';
import { canBookIn } from '../../access/utils/can-book-in.js';
import { canReadBrandClients } from '../../access/utils/can-read-brand-clients.js';
import { TokenPayloadDto } from '../../auth/dto/token-payload.dto.js';
import { BookingAccessService } from '../../bookings/services/booking-access.service.js';
import { ClientPhoneReach } from '../../clients/finder/interfaces/client-phone-reach.interface.js';
import { ShownPhone } from '../../clients/finder/interfaces/shown-phone.interface.js';
import { shownPhone } from '../../clients/finder/rules/shown-phone.js';
import { ClientFinderService } from '../../clients/finder/services/client-finder.service.js';
import { ClientPhoneAccessService } from '../../clients/finder/services/client-phone-access.service.js';
import { OpenedBookingAction } from '../interfaces/staff-booking-card-action.type.js';
import { StaffNoticeCardBooking } from '../interfaces/staff-notice-card-booking.interface.js';
import { openedBookingActions } from '../rules/opened-booking.rules.js';
import { staffPrincipal } from '../rules/staff-principal.rules.js';

/** What a person may see and do in a booking they opened, by their access now. */
@Injectable()
export class OpenedBookingAccess {
  constructor(
    private readonly access: AccessService,
    private readonly bookings: BookingAccessService,
    private readonly phones: ClientPhoneAccessService,
    private readonly finder: ClientFinderService,
  ) {}

  /**
   * Null: they do not see the booking any more. Past the cache: the message stays with the person, and a card drawn by
   * the old access would keep the number in it.
   */
  async reader(
    userId: string,
    booking: StaffNoticeCardBooking,
  ): Promise<TokenPayloadDto | null> {
    const user = await this.access.freshUserAccess(userId);
    const principal = user && staffPrincipal(userId, user);
    return principal &&
      !booking.deleted &&
      (await this.bookings.canRead(principal, booking))
      ? principal
      : null;
  }

  canManage(
    reader: TokenPayloadDto,
    booking: StaffNoticeCardBooking,
  ): Promise<boolean> {
    return this.bookings.canManage(reader, booking);
  }

  canBook(
    reader: TokenPayloadDto,
    { locationId }: StaffNoticeCardBooking,
  ): boolean {
    return canBookIn(reader, locationId);
  }

  async actions(
    reader: TokenPayloadDto,
    booking: StaffNoticeCardBooking,
    now: Date,
  ): Promise<OpenedBookingAction[]> {
    if (!(await this.canManage(reader, booking))) return [];
    return openedBookingActions(
      booking,
      this.bookings.canReturnCompleted(reader, booking.locationId),
      now,
    );
  }

  readsClients(reader: TokenPayloadDto, brandId: string): boolean {
    return canReadBrandClients(reader, brandId);
  }

  /** Null: the booking has no number. */
  async phone(
    reader: TokenPayloadDto,
    brandId: string,
    booking: StaffNoticeCardBooking,
  ): Promise<ShownPhone | null> {
    const reach = await this.phones.reach(reader, brandId);
    if (booking.clientId) return this.finder.phone(booking.clientId, reach);
    return booking.clientPhone
      ? shownPhone(booking.clientPhone, isWithin(reach, booking))
      : null;
  }
}

/** A booking of nobody in the client base, by the rule of the client search. */
function isWithin(
  { all, locationIds, staffIds }: ClientPhoneReach,
  { locationId, status, items }: StaffNoticeCardBooking,
): boolean {
  return (
    all ||
    locationIds.includes(locationId) ||
    (status !== BookingStatus.CANCELLED &&
      items.some((item) => staffIds.includes(item.staffId)))
  );
}
