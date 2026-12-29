import { HttpStatus, Injectable } from '@nestjs/common';
import {
  PhoneCodeSmsStatus,
  PhoneVerification,
  PhoneVerificationStatus,
  Prisma,
} from '@prisma/client';
import { randomUUID } from 'node:crypto';
import { DatabaseService } from '../../../database/database.service.js';
import { requireTransaction } from '../../../shared/database/transactions/transaction-context.js';
import { AppException } from '../../../shared/exceptions/app.exception.js';
import regularExpressions from '../../../shared/regular-expressions.js';
import { ErrorCode } from '../../../shared/validation/error-codes.enum.js';
import {
  CODE_ATTEMPTS,
  CODE_TTL_MS,
  DAY_MS,
  GUEST_PAGE_SMS_PLATFORM_DAY,
  HOUR_MS,
  REQUEST_WINDOW_MS,
  RESEND_PAUSE_MS,
  SMS_PER_IP_HOUR,
  SMS_PER_LOCATION_DAY,
  SMS_PER_PHONE_DAY,
  SMS_PER_PHONE_HOUR,
  SMS_PER_PLATFORM_DAY,
} from '../constants/phone-verification.constants.js';
import { PhoneCodePurpose } from '../enums/phone-code-purpose.enum.js';
import { PhoneVerificationReason } from '../enums/phone-verification-reason.enum.js';
import { PhoneVerificationState } from '../enums/phone-verification-state.enum.js';
import { ReservedPhoneCode } from '../interfaces/reserved-phone-code.interface.js';
import { StartPhoneVerification } from '../interfaces/start-phone-verification.interface.js';
import { verificationResult } from '../rules/verification-result.rules.js';
import { PhoneCodeService } from './phone-code.service.js';
import { AdvisoryLock } from '../../../shared/database/transactions/advisory-lock.js';

/** SMS that cost money or may have: a failed one takes no limit. */
const COUNTED: Prisma.PhoneCodeSmsWhereInput = {
  status: { not: PhoneCodeSmsStatus.FAILED },
};

/** Decides whether a code may be sent and takes its place in the limits. */
@Injectable()
export class PhoneCodeReservationService {
  constructor(
    private readonly codes: PhoneCodeService,
    private readonly db: DatabaseService,
  ) {}

  async reserve(input: StartPhoneVerification): Promise<ReservedPhoneCode> {
    // One lock for all: the limits are shared, the transaction is short and waits for no provider.
    await AdvisoryLock.xact('phone-code');
    const now = new Date();
    const { phone } = input;
    // A verified phone starts a code like any other: that opens its certificates in a new browser.
    if (!regularExpressions.smsCodePhone.test(phone))
      return this.unavailable(
        input,
        PhoneVerificationReason.FOREIGN_PHONE,
        now,
      );
    const current = await this.current(input, now);
    const pauseUntil = await this.pauseUntil(phone, now);
    if (pauseUntil) {
      // A reloaded page forgot its attempt: the live code of this phone and location shows again.
      const live = current ? null : await this.live(input, now);
      if (live) return this.resumed(live, pauseUntil);
      throw new AppException(
        ErrorCode.PHONE_CODE_TOO_EARLY,
        HttpStatus.TOO_MANY_REQUESTS,
        { resendAt: pauseUntil.toISOString() },
      );
    }
    const platform = await this.countPlatform(input, now);
    if (platform === null)
      return current && this.staysOpen(current, input.purpose, now)
        ? this.keepCode(current, input.purpose, now)
        : this.unavailable(input, PhoneVerificationReason.LIMIT, now);
    return this.newCode(input, current, platform + 1, now);
  }

  /** Without SMS a booking still goes as a request; «Мои записи» opens only by a code that works. */
  private staysOpen(
    { expiresAt, attempts }: PhoneVerification,
    purpose: PhoneCodePurpose,
    now: Date,
  ): boolean {
    if (purpose === PhoneCodePurpose.BOOKING) return true;
    return expiresAt !== null && expiresAt > now && attempts < CODE_ATTEMPTS;
  }

  /** A booking may go as a request without a code; signing in to «Мои записи» never opens that way. */
  private requestFrom(purpose: PhoneCodePurpose, at: Date): Date | null {
    return purpose === PhoneCodePurpose.BOOKING ? at : null;
  }

  private async newCode(
    { phone, locationId, ip, purpose }: StartPhoneVerification,
    current: PhoneVerification | null,
    platformCount: number,
    now: Date,
  ): Promise<ReservedPhoneCode> {
    requireTransaction();
    const id = current?.id ?? randomUUID();
    const code = this.codes.generate();
    const resendAt = new Date(now.getTime() + RESEND_PAUSE_MS);
    const data = {
      status: PhoneVerificationStatus.ACTIVE,
      codeHash: this.codes.hash(id, code),
      expiresAt: new Date(now.getTime() + CODE_TTL_MS),
      attempts: 0,
      // The second SMS of one verification opens the way without the code.
      requestAllowedAt: current ? this.requestFrom(purpose, resendAt) : null,
    };
    await this.db.phoneVerification.upsert({
      where: { id },
      create: { id, phone, locationId, ...data },
      update: data,
    });
    const sms = await this.db.phoneCodeSms.create({
      data: { verificationId: id, phone, locationId, ip, purpose },
    });
    return {
      result: {
        ...verificationResult(PhoneVerificationState.CODE_SENT),
        verificationId: id,
        expiresAt: data.expiresAt,
        resendAt,
        canRequestWithoutCodeAt: data.requestAllowedAt,
      },
      sms: { smsId: sms.id, verificationId: id, code, platformCount },
    };
  }

  private async current(
    { verificationId, phone, locationId }: StartPhoneVerification,
    now: Date,
  ): Promise<PhoneVerification | null> {
    if (!verificationId) return null;
    return this.db.phoneVerification.findFirst({
      where: {
        id: verificationId,
        phone,
        locationId,
        status: PhoneVerificationStatus.ACTIVE,
        createdAt: { gte: new Date(now.getTime() - REQUEST_WINDOW_MS) },
      },
    });
  }

  /** The end of the pause after the last SMS to the phone, or null when a new SMS may go. */
  private async pauseUntil(phone: string, now: Date): Promise<Date | null> {
    const last = await this.db.phoneCodeSms.findFirst({
      where: { ...COUNTED, phone },
      orderBy: { createdAt: 'desc' },
    });
    if (!last) return null;
    const resendAt = new Date(last.createdAt.getTime() + RESEND_PAUSE_MS);
    return resendAt > now ? resendAt : null;
  }

  /** The newest attempt of the phone at the location whose code still works. */
  private async live(
    { phone, locationId }: StartPhoneVerification,
    now: Date,
  ): Promise<PhoneVerification | null> {
    return this.db.phoneVerification.findFirst({
      where: {
        phone,
        locationId,
        status: PhoneVerificationStatus.ACTIVE,
        expiresAt: { gt: now },
        createdAt: { gte: new Date(now.getTime() - REQUEST_WINDOW_MS) },
      },
      orderBy: { createdAt: 'desc' },
    });
  }

  /** The live attempt as it is, without a new SMS: the guest types the code already sent. */
  private resumed(live: PhoneVerification, resendAt: Date): ReservedPhoneCode {
    return {
      result: {
        ...verificationResult(PhoneVerificationState.CODE_SENT),
        verificationId: live.id,
        expiresAt: live.expiresAt,
        resendAt,
        canRequestWithoutCodeAt: live.requestAllowedAt,
      },
      sms: null,
    };
  }

  /** SMS of the platform in the last day, or null when any limit is used up. */
  private async countPlatform(
    { phone, ip, locationId, purpose }: StartPhoneVerification,
    now: Date,
  ): Promise<number | null> {
    const hour = { gt: new Date(now.getTime() - HOUR_MS) };
    const day = { gt: new Date(now.getTime() - DAY_MS) };
    const count = (where: Prisma.PhoneCodeSmsWhereInput) =>
      this.db.phoneCodeSms.count({ where: { ...COUNTED, ...where } });
    const platform = await count({ createdAt: day });
    const free =
      platform <
        (purpose === PhoneCodePurpose.GUEST_PAGE
          ? GUEST_PAGE_SMS_PLATFORM_DAY
          : SMS_PER_PLATFORM_DAY) &&
      (await count({ phone, createdAt: hour })) < SMS_PER_PHONE_HOUR &&
      (await count({ phone, createdAt: day })) < SMS_PER_PHONE_DAY &&
      (await count({ ip, createdAt: hour })) < SMS_PER_IP_HOUR &&
      (await count({ locationId, purpose, createdAt: day })) <
        SMS_PER_LOCATION_DAY;
    return free ? platform : null;
  }

  /** No more SMS, but the sent code still works and a request is open at once. */
  private async keepCode(
    current: PhoneVerification,
    purpose: PhoneCodePurpose,
    now: Date,
  ): Promise<ReservedPhoneCode> {
    requireTransaction();
    const requestAllowedAt = this.requestFrom(purpose, now);
    await this.db.phoneVerification.update({
      where: { id: current.id },
      data: { requestAllowedAt },
    });
    return {
      result: {
        ...verificationResult(PhoneVerificationState.CODE_SENT),
        verificationId: current.id,
        expiresAt: current.expiresAt,
        canRequestWithoutCodeAt: requestAllowedAt,
      },
      sms: null,
    };
  }

  private async unavailable(
    { phone, locationId, purpose }: StartPhoneVerification,
    reason: PhoneVerificationReason,
    now: Date,
  ): Promise<ReservedPhoneCode> {
    requireTransaction();
    const requestAllowedAt = this.requestFrom(purpose, now);
    const { id } = await this.db.phoneVerification.create({
      data: {
        phone,
        locationId,
        status: PhoneVerificationStatus.UNAVAILABLE,
        requestAllowedAt,
      },
    });
    return {
      result: {
        ...verificationResult(PhoneVerificationState.UNAVAILABLE),
        verificationId: id,
        canRequestWithoutCodeAt: requestAllowedAt,
        reason,
      },
      sms: null,
    };
  }
}
