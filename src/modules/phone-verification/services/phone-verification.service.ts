import { HttpStatus, Inject, Injectable, Logger } from '@nestjs/common';
import {
  PhoneCodeSmsStatus,
  PhoneVerificationStatus,
  Prisma,
} from '@prisma/client';
import { DatabaseService } from '../../../database/database.service.js';
import { AppException } from '../../../shared/exceptions/app.exception.js';
import { SmsSendStatus } from '../../../shared/sms/enums/sms-send-status.enum.js';
import type { SmsProvider } from '../../../shared/sms/interfaces/sms-provider.interface.js';
import { SMS_PROVIDER } from '../../../shared/sms/sms-provider.token.js';
import { ErrorCode } from '../../../shared/validation/error-codes.enum.js';
import { PhoneSmsAlert } from '../../notifications/enums/phone-sms-alert.enum.js';
import {
  CODE_ATTEMPTS,
  DAY_MS,
  HISTORY_DAYS,
  HOUR_MS,
  LOW_CREDITS,
  PLATFORM_ALERT_COUNTS,
  REQUEST_WINDOW_MS,
} from '../constants/phone-verification.constants.js';
import { PhoneVerificationReason } from '../enums/phone-verification-reason.enum.js';
import { PhoneVerificationState } from '../enums/phone-verification-state.enum.js';
import { PhoneCodePurpose } from '../enums/phone-code-purpose.enum.js';
import { ConfirmPhoneCode } from '../interfaces/confirm-phone-code.interface.js';
import { PhoneVerificationResult } from '../interfaces/phone-verification-result.interface.js';
import { StartPhoneVerification } from '../interfaces/start-phone-verification.interface.js';
import { verificationResult } from '../rules/verification-result.rules.js';
import { PhoneCodeReservationService } from './phone-code-reservation.service.js';
import { PhoneCodeService } from './phone-code.service.js';
import { PhoneSmsAlertService } from './phone-sms-alert.service.js';
import { VerifiedPhoneService } from './verified-phone.service.js';

@Injectable()
export class PhoneVerificationService {
  private readonly logger = new Logger(PhoneVerificationService.name);

  constructor(
    private readonly db: DatabaseService,
    private readonly codes: PhoneCodeService,
    private readonly reservations: PhoneCodeReservationService,
    private readonly verified: VerifiedPhoneService,
    private readonly alerts: PhoneSmsAlertService,
    @Inject(SMS_PROVIDER) private readonly provider: SmsProvider,
  ) {}

  async start(input: StartPhoneVerification): Promise<PhoneVerificationResult> {
    const { result, sms } = await this.db.$transaction((tx) =>
      this.reservations.reserve(input, tx),
    );
    if (!sms) return result;
    if (PLATFORM_ALERT_COUNTS.includes(sms.platformCount))
      await this.alerts.send(PhoneSmsAlert.LIMIT, String(sms.platformCount));

    // Outside the transaction: the provider may take seconds to answer.
    const answer = await this.provider.send({
      phone: input.phone,
      text: this.codes.text(sms.code),
    });
    if (answer.status === SmsSendStatus.REJECTED)
      return this.failed(
        sms.smsId,
        sms.verificationId,
        input.purpose,
        answer.error ?? '-',
      );
    if (answer.status === SmsSendStatus.UNKNOWN)
      this.logger.warn(
        `SMS answer unknown: id=${sms.smsId} error=${answer.error ?? '-'}`,
      );
    await this.db.phoneCodeSms.update({
      where: { id: sms.smsId },
      data: {
        status:
          answer.status === SmsSendStatus.SENT
            ? PhoneCodeSmsStatus.SENT
            : PhoneCodeSmsStatus.UNKNOWN,
        providerId: answer.providerId,
      },
    });
    return result;
  }

  async confirm(input: ConfirmPhoneCode): Promise<void> {
    const { verificationId: id, phone, locationId, code } = input;
    const now = new Date();
    const own = { id, phone, locationId, expiresAt: { gt: now } };
    // Counted before the comparison, so parallel guesses cannot exceed the limit.
    const { count } = await this.db.phoneVerification.updateMany({
      where: {
        ...own,
        status: PhoneVerificationStatus.ACTIVE,
        attempts: { lt: CODE_ATTEMPTS },
      },
      data: { attempts: { increment: 1 } },
    });
    const found = await this.db.phoneVerification.findFirst({ where: own });
    if (!found?.codeHash) throw this.expired();
    const matches = this.codes.matches(id, code, found.codeHash);
    if (count === 0) {
      // A repeat of the request that has already succeeded.
      if (matches && found.status === PhoneVerificationStatus.VERIFIED) return;
      throw this.expired();
    }
    if (!matches) {
      const attemptsLeft = CODE_ATTEMPTS - found.attempts;
      if (attemptsLeft <= 0) throw this.expired();
      throw new AppException(
        ErrorCode.PHONE_CODE_INVALID,
        HttpStatus.BAD_REQUEST,
        { attemptsLeft },
      );
    }
    await this.db.$transaction(async (tx) => {
      // A code replaced meanwhile by a new one confirms nothing.
      const closed = await tx.phoneVerification.updateMany({
        where: { id, codeHash: found.codeHash },
        data: { status: PhoneVerificationStatus.VERIFIED },
      });
      if (closed.count === 0) throw this.expired();
      await this.verified.markVerified(phone, tx, now);
    });
  }

  /** Whether the guest may send the booking without the code by this verification. */
  async isRequestAllowed(
    id: string,
    phone: string,
    locationId: string,
    tx: Prisma.TransactionClient,
    now = new Date(),
  ): Promise<boolean> {
    const found = await tx.phoneVerification.findFirst({
      where: {
        id,
        phone,
        locationId,
        status: { not: PhoneVerificationStatus.VERIFIED },
        requestAllowedAt: { lte: now },
        createdAt: { gte: new Date(now.getTime() - REQUEST_WINDOW_MS) },
      },
      select: { id: true },
    });
    return found !== null;
  }

  async deleteOld(now = new Date()): Promise<number> {
    const { count } = await this.db.phoneVerification.deleteMany({
      where: {
        createdAt: { lt: new Date(now.getTime() - HISTORY_DAYS * DAY_MS) },
      },
    });
    return count;
  }

  async checkCredits(): Promise<void> {
    const credits = await this.provider.credits();
    if (credits !== null && credits < LOW_CREDITS)
      await this.alerts.send(PhoneSmsAlert.CREDITS, String(credits));
  }

  private async failed(
    smsId: string,
    verificationId: string,
    purpose: PhoneCodePurpose,
    error: string,
  ): Promise<PhoneVerificationResult> {
    const now = new Date();
    const requestAllowedAt = purpose === PhoneCodePurpose.BOOKING ? now : null;
    this.logger.error(`SMS not sent: id=${smsId} error=${error}`);
    const recent = await this.db.phoneCodeSms.findFirst({
      where: {
        status: PhoneCodeSmsStatus.FAILED,
        createdAt: { gt: new Date(now.getTime() - HOUR_MS) },
      },
      select: { id: true },
    });
    await this.db.$transaction([
      this.db.phoneCodeSms.update({
        where: { id: smsId },
        data: { status: PhoneCodeSmsStatus.FAILED },
      }),
      this.db.phoneVerification.update({
        where: { id: verificationId },
        data: {
          status: PhoneVerificationStatus.UNAVAILABLE,
          codeHash: null,
          requestAllowedAt,
        },
      }),
    ]);
    if (!recent) await this.alerts.send(PhoneSmsAlert.PROVIDER, error);
    return {
      ...verificationResult(PhoneVerificationState.UNAVAILABLE),
      verificationId,
      canRequestWithoutCodeAt: requestAllowedAt,
      reason: PhoneVerificationReason.PROVIDER,
    };
  }

  private expired(): AppException {
    return new AppException(ErrorCode.PHONE_CODE_EXPIRED, HttpStatus.GONE);
  }
}
