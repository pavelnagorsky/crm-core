import { ForbiddenException, HttpStatus, Injectable } from '@nestjs/common';
import { GroupSession } from '@prisma/client';
import { AppException } from '../../../shared/exceptions/app.exception.js';
import { ErrorCode } from '../../../shared/validation/error-codes.enum.js';
import {
  addedItemStaffId,
  editsComposition,
} from '../rules/booking-composition.rules.js';
import { Claim } from '../../access/enums/claim.enum.js';
import { Read, Write } from '../../access/utils/permission.js';
import {
  assertPermission,
  hasPermission,
} from '../../access/utils/assert-permission.js';
import { DiscountChoiceMode } from '../../pricing/engine/enums/discount-choice-mode.enum.js';
import { UpdateBookingDto } from '../dto/update-booking.dto.js';
import { canReadBrandClients } from '../../access/utils/can-read-brand-clients.js';
import { TokenPayloadDto } from '../../auth/dto/token-payload.dto.js';
import { StaffAccessService } from '../../staff/services/staff-access.service.js';
import { BookingStatus } from '../enums/booking-status.enum.js';
import { BookingParticipation } from '../interfaces/booking-participation.interface.js';
import { BookingWithItems } from '../interfaces/booking-with-items.interface.js';

@Injectable()
export class BookingAccessService {
  constructor(private readonly staffAccess: StaffAccessService) {}

  readStaffId(
    token: TokenPayloadDto,
    locationId: string,
  ): Promise<string | undefined> {
    return this.staffAccess.resolveStaffId(
      token,
      locationId,
      Read(Claim.BOOKING),
      Read(Claim.BOOKING_OWN),
    );
  }

  async assertRead(
    token: TokenPayloadDto,
    booking: BookingParticipation,
  ): Promise<void> {
    this.assertParticipant(
      booking,
      await this.readStaffId(token, booking.locationId),
    );
  }

  /** As `assertRead`, for a view that only hides what the caller may not see. */
  async canRead(
    token: TokenPayloadDto,
    booking: BookingParticipation,
  ): Promise<boolean> {
    return isAllowed(this.assertRead(token, booking));
  }

  /** Own staff profile when the caller creates only bookings they take part in; undefined for booking:write. */
  createStaffId(
    token: TokenPayloadDto,
    locationId: string,
  ): Promise<string | undefined> {
    return this.staffAccess.resolveStaffId(
      token,
      locationId,
      Write(Claim.BOOKING),
      Write(Claim.BOOKING_OWN),
    );
  }

  /**
   * A group session of the caller's own when they manage only bookings they take part in; returns
   * their staff profile, as `assertManageParticipant` (docs/companies-groups-tech.md, 11.1).
   */
  async assertManageSession(
    token: TokenPayloadDto,
    session: Pick<GroupSession, 'locationId' | 'staffId'>,
  ): Promise<string | undefined> {
    const staffId = await this.createStaffId(token, session.locationId);
    this.assertOwnSession(session, staffId);
    return staffId;
  }

  async assertReadSession(
    token: TokenPayloadDto,
    session: Pick<GroupSession, 'locationId' | 'staffId'>,
  ): Promise<void> {
    this.assertOwnSession(
      session,
      await this.readStaffId(token, session.locationId),
    );
  }

  async assertManage(
    token: TokenPayloadDto,
    booking: BookingParticipation,
  ): Promise<void> {
    await this.assertManageParticipant(token, booking);
  }

  /**
   * As `assertManage`; returns the caller's own staff profile when they may manage only
   * bookings they take part in (booking.own:write), so that a write checks it again on the
   * locked booking. Undefined for booking:write.
   */
  async assertManageParticipant(
    token: TokenPayloadDto,
    booking: BookingParticipation,
  ): Promise<string | undefined> {
    const staffId = await this.staffAccess.resolveStaffId(
      token,
      booking.locationId,
      Write(Claim.BOOKING),
      Write(Claim.BOOKING_OWN),
    );
    this.assertParticipant(booking, staffId);
    return staffId;
  }

  /** As `assertManage`, for a view that only hides what the caller may not do. */
  async canManage(
    token: TokenPayloadDto,
    booking: BookingParticipation,
  ): Promise<boolean> {
    return isAllowed(this.assertManage(token, booking));
  }

  /** Taking a visit out of COMPLETED cancels the accrual of the master and returns the abonement visit. */
  canReturnCompleted(token: TokenPayloadDto, locationId: string): boolean {
    return hasPermission(token, Write(Claim.ORDER_RETURN), locationId);
  }

  async assertEdit(
    token: TokenPayloadDto,
    booking: BookingWithItems,
  ): Promise<void> {
    await this.assertManage(token, booking);
    if (
      booking.status === BookingStatus.COMPLETED &&
      !hasPermission(token, Write(Claim.BOOKING), booking.locationId)
    ) {
      throw new ForbiddenException(
        'Completed bookings can only be edited by a manager or owner',
      );
    }
  }

  /**
   * PUT bookings/:id: editing the booking, plus sale-price:override for a changed custom price or
   * a discount picked by hand and order:write for confirming products.
   */
  async assertUpdate(
    token: TokenPayloadDto,
    current: BookingWithItems,
    dto: UpdateBookingDto,
  ): Promise<void> {
    await this.assertEdit(token, current);
    const { locationId } = current;
    if (editsComposition(dto))
      this.assertStaysParticipant(
        current,
        dto,
        await this.assertManageParticipant(token, current),
      );
    // A missing custom price keeps it (a new length resets it to the computed price).
    const priceChanged = dto.items?.some((patch) => {
      if (patch.customPrice === undefined) return false;
      const previous = current.items.find(
        (item) => item.id === patch.id,
      )?.customPrice;
      return patch.customPrice === null
        ? previous != null
        : previous == null || !previous.equals(patch.customPrice);
    });
    const discountPicked = dto.items?.some(
      (patch) =>
        patch.promotion !== undefined &&
        patch.promotion.mode !== DiscountChoiceMode.AUTO,
    );
    if (priceChanged || discountPicked)
      assertPermission(token, Write(Claim.SALE_PRICE_OVERRIDE), locationId);
    if (dto.confirmProductItemIds?.length)
      assertPermission(token, Write(Claim.ORDER), locationId);
  }

  /**
   * A master who manages only their own visits keeps a service of their own after adding and
   * removing services (403 BOOKING_OWN_STAFF_REQUIRED).
   */
  private assertStaysParticipant(
    current: BookingWithItems,
    dto: UpdateBookingDto,
    ownStaffId: string | undefined,
  ): void {
    if (!ownStaffId) return;
    const removed = new Set(dto.removeItemIds ?? []);
    const keeps = current.items.some(
      (item) => !removed.has(item.id) && item.staffId === ownStaffId,
    );
    const adds = (dto.addItems ?? []).some(
      (item) =>
        addedItemStaffId(current, dto.removeItemIds ?? [], item.staffId) ===
        ownStaffId,
    );
    if (!keeps && !adds)
      throw new AppException(
        ErrorCode.BOOKING_OWN_STAFF_REQUIRED,
        HttpStatus.FORBIDDEN,
      );
  }

  /** PATCH bookings/:id/status: taking a visit out of COMPLETED also needs order-return:write. */
  async assertStatusChange(
    token: TokenPayloadDto,
    current: BookingWithItems,
    status: BookingStatus,
  ): Promise<void> {
    await this.assertManage(token, current);
    if (
      current.status === BookingStatus.COMPLETED &&
      status !== BookingStatus.COMPLETED
    )
      assertPermission(token, Write(Claim.ORDER_RETURN), current.locationId);
  }

  /** POST bookings/:id/cancel: a completed visit also needs order-return:write. */
  async assertCancel(
    token: TokenPayloadDto,
    current: BookingWithItems,
  ): Promise<void> {
    await this.assertManage(token, current);
    this.assertReturnOfCompleted(token, current);
  }

  /** DELETE bookings/:id: booking-delete:write; a completed visit also order-return:write. */
  assertDelete(token: TokenPayloadDto, current: BookingWithItems): void {
    assertPermission(token, Write(Claim.BOOKING_DELETE), current.locationId);
    this.assertReturnOfCompleted(token, current);
  }

  /** Client history follows client reading: client:read, or creating bookings in the brand. */
  assertClientRead(token: TokenPayloadDto, brandId: string): void {
    if (!canReadBrandClients(token, brandId))
      throw new ForbiddenException('Access denied');
  }

  /** Reviews are a separate permission: staff reading their own bookings do not see them. */
  canReadReview(token: TokenPayloadDto, locationId: string): boolean {
    return hasPermission(token, Read(Claim.REVIEW), locationId);
  }

  private assertReturnOfCompleted(
    token: TokenPayloadDto,
    current: BookingWithItems,
  ): void {
    if (current.status === BookingStatus.COMPLETED)
      assertPermission(token, Write(Claim.ORDER_RETURN), current.locationId);
  }

  private assertOwnSession(
    session: Pick<GroupSession, 'staffId'>,
    staffId: string | undefined,
  ): void {
    if (staffId && session.staffId !== staffId)
      throw new ForbiddenException('Access denied');
  }

  private assertParticipant(
    booking: BookingParticipation,
    staffId: string | undefined,
  ): void {
    if (staffId && !booking.items.some((item) => item.staffId === staffId)) {
      throw new ForbiddenException('Access denied');
    }
  }
}

async function isAllowed(check: Promise<void>): Promise<boolean> {
  try {
    await check;
    return true;
  } catch (error) {
    if (error instanceof ForbiddenException) return false;
    throw error;
  }
}
