import { Injectable, Logger } from '@nestjs/common';
import { ExclusiveCron } from '../../../shared/cron/decorators/exclusive-cron.decorator.js';
import { PhoneVerificationService } from '../services/phone-verification.service.js';
import { VerifiedPhoneService } from '../services/verified-phone.service.js';

@Injectable()
export class PhoneVerificationCron {
  private readonly logger = new Logger(PhoneVerificationCron.name);

  constructor(
    private readonly verifications: PhoneVerificationService,
    private readonly verified: VerifiedPhoneService,
  ) {}

  @ExclusiveCron('0 20 3 * * *')
  async cleanUp(): Promise<void> {
    const old = await this.verifications.deleteOld();
    const expired = await this.verified.deleteExpired();
    this.logger.log(`phone verifications deleted: ${old}, phones: ${expired}`);
  }

  @ExclusiveCron('0 30 6 * * *')
  async checkCredits(): Promise<void> {
    await this.verifications.checkCredits();
  }
}
