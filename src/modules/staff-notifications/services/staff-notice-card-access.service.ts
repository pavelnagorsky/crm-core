import { Injectable } from '@nestjs/common';
import { StaffNotificationKind, TelegramCard } from '@prisma/client';
import { AccessService } from '../../access/services/access.service.js';
import { hasGlobalPermission } from '../../access/utils/has-global-permission.js';
import { BookingAccessService } from '../../bookings/services/booking-access.service.js';
import { StaffBookingCardState } from '../enums/staff-booking-card-state.enum.js';
import { StaffNoticeCardAction } from '../interfaces/staff-booking-card-action.type.js';
import { StaffNoticeCardBooking } from '../interfaces/staff-notice-card-booking.interface.js';
import { StaffNoticeCardPayload } from '../interfaces/staff-notice-card-payload.interface.js';
import { StaffNoticeViewer } from '../interfaces/staff-notice-viewer.interface.js';
import { StaffNotificationData } from '../interfaces/staff-notification-data.type.js';
import {
  asksToWait,
  bookingCardState,
  isExpected,
  onlyPerformer,
} from '../rules/staff-booking-card.rules.js';
import {
  deliverySpec,
  mayReceive,
} from '../rules/staff-notification-registry.rules.js';
import { staffPrincipal } from '../rules/staff-principal.rules.js';

/** What a person may see and do on a Telegram card of a notification, by their access now. */
@Injectable()
export class StaffNoticeCardAccess {
  constructor(
    private readonly access: AccessService,
    private readonly bookings: BookingAccessService,
  ) {}

  /** Null: they would not get this notification any more. An administrator of Klendo sees any card they asked for. */
  async viewer(
    card: Pick<TelegramCard, 'locationId' | 'brandId' | 'payload'>,
    userId: string,
  ): Promise<StaffNoticeViewer | null> {
    const { coalesce, data, onRequest } =
      card.payload as unknown as StaffNoticeCardPayload;
    const [user, access] = await Promise.all([
      this.access.userAccess(userId),
      card.locationId
        ? this.access.staffNotificationAccess(userId, card.locationId)
        : this.access.staffNotificationBrandAccess(userId, card.brandId),
    ]);
    const found = deliverySpec(coalesce, data.kind);
    if (!user || !found) return null;
    const principal = staffPrincipal(userId, user);
    if (onRequest && hasGlobalPermission(user.permissions))
      return { principal, bookings: 'ALL' };
    if (!access || !mayReceive(found.definition.reach, access)) return null;
    return { principal, bookings: access.bookings };
  }

  /** The booking is one they read: any of the location, or their own. */
  seesBooking(
    { bookings, principal }: StaffNoticeViewer,
    booking: Pick<StaffNoticeCardBooking, 'items'>,
  ): boolean {
    return (
      bookings === 'ALL' ||
      (bookings === 'OWN' &&
        booking.items.some((item) => item.staffUserId === principal.sub))
    );
  }

  /**
   * Answers for a request whose time has not come, and for a client who is late (`sent` - what the notification behind
   * the card said). A visit of several masters and a seat in a group class are moved in the cabinet.
   */
  async actions(
    { principal }: StaffNoticeViewer,
    booking: StaffNoticeCardBooking,
    sent: StaffNotificationData,
    now: Date,
  ): Promise<StaffNoticeCardAction[]> {
    const asks =
      bookingCardState(booking, now) === StaffBookingCardState.WAITING;
    const isLate =
      sent.kind === StaffNotificationKind.CLIENT_LATE &&
      booking.late !== null &&
      isExpected(booking);
    if (!asks && !isLate) return [];
    if (!(await this.bookings.canManage(principal, booking))) return [];
    const move: StaffNoticeCardAction[] =
      !booking.groupSessionId && onlyPerformer(booking.items) ? ['move'] : [];
    return [
      ...(isLate && asksToWait(booking, sent.lateMinutes, now)
        ? (['wait'] as const)
        : []),
      ...(asks ? (['confirm', ...move, 'cancel'] as const) : move),
    ];
  }
}
