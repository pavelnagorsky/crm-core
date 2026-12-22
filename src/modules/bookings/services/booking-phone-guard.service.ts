import { HttpStatus, Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { DatabaseService } from '../../../database/database.service.js';
import { AdvisoryLock } from '../../../shared/database/transactions/advisory-lock.js';
import { AppException } from '../../../shared/exceptions/app.exception.js';
import { ErrorCode } from '../../../shared/validation/error-codes.enum.js';
import {
  DAY_MS,
  HISTORY_DAYS,
  OPEN_REQUESTS_PER_PHONE,
  REQUESTS_PER_IP_DAY,
} from '../../phone-verification/constants/phone-verification.constants.js';
import { GroupWaitlistFacade } from '../../group-sessions/group-waitlist.facade.js';
import { PhoneRequestLimit } from '../../phone-verification/enums/phone-request-limit.enum.js';
import { PhoneVerificationService } from '../../phone-verification/services/phone-verification.service.js';
import { VerifiedPhoneService } from '../../phone-verification/services/verified-phone.service.js';
import { BookingStatus } from '../enums/booking-status.enum.js';
import { BookingPhoneAdmission } from '../interfaces/booking-phone-admission.interface.js';

/** Lets an online booking in by a verified phone, or as a request without the code. */
@Injectable()
export class BookingPhoneGuardService {
  constructor(
    private readonly db: DatabaseService,
    private readonly phones: VerifiedPhoneService,
    private readonly verifications: PhoneVerificationService,
    private readonly waitlists: GroupWaitlistFacade,
  ) {}

  async admit(
    tx: Prisma.TransactionClient,
    locationId: string,
    phone: string,
    verificationId: string | undefined,
    ip: string,
  ): Promise<BookingPhoneAdmission> {
    if (await this.phones.touch(phone, tx))
      return { unverified: false, requestIp: null };
    if (!verificationId)
      throw new AppException(
        ErrorCode.PHONE_VERIFICATION_REQUIRED,
        HttpStatus.CONFLICT,
      );
    const allowed = await this.verifications.isRequestAllowed(
      verificationId,
      phone,
      locationId,
      tx,
    );
    if (!allowed)
      throw new AppException(
        ErrorCode.PHONE_REQUEST_NOT_ALLOWED,
        HttpStatus.CONFLICT,
      );
    await this.assertLimits(tx, phone, ip);
    return { unverified: true, requestIp: ip };
  }

  /** The IP of a request is kept only for its limit; of a waitlist entry too. */
  async clearOldIps(now = new Date()): Promise<number> {
    const before = new Date(now.getTime() - HISTORY_DAYS * DAY_MS);
    const { count } = await this.db.booking.updateMany({
      where: {
        phoneUnverified: true,
        requestIp: { not: null },
        createdAt: { lt: before },
      },
      data: { requestIp: null },
    });
    return count + (await this.waitlists.clearIpsBefore(before));
  }

  private async assertLimits(
    tx: Prisma.TransactionClient,
    phone: string,
    ip: string,
  ): Promise<void> {
    // Always in this order; parallel requests must not both see a free place.
    await AdvisoryLock.xact(tx, 'phone-request-ip', ip);
    await AdvisoryLock.xact(tx, 'phone-request', phone);
    const now = new Date();
    const waiting = await this.waitlists.countUnverified(tx, {
      phone,
      waitingAt: now,
    });
    const open = await tx.booking.count({
      where: {
        phoneUnverified: true,
        clientPhone: phone,
        status: BookingStatus.PENDING,
        deletedAt: null,
        startAt: { gt: now },
      },
    });
    if (open + waiting >= OPEN_REQUESTS_PER_PHONE)
      throw this.limit(PhoneRequestLimit.PHONE);
    const since = new Date(now.getTime() - DAY_MS);
    const waitingFromIp = await this.waitlists.countUnverified(tx, {
      requestIp: ip,
      since,
    });
    const fromIp = await tx.booking.count({
      where: {
        phoneUnverified: true,
        requestIp: ip,
        createdAt: { gt: since },
      },
    });
    if (fromIp + waitingFromIp >= REQUESTS_PER_IP_DAY)
      throw this.limit(PhoneRequestLimit.IP);
  }

  private limit(reason: PhoneRequestLimit): AppException {
    return new AppException(
      ErrorCode.PHONE_REQUEST_LIMIT,
      HttpStatus.CONFLICT,
      { reason },
    );
  }
}
