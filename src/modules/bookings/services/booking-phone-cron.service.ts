import { Injectable } from '@nestjs/common';
import { ExclusiveCron } from '../../../shared/cron/decorators/exclusive-cron.decorator.js';
import { BookingPhoneGuardService } from './booking-phone-guard.service.js';

@Injectable()
export class BookingPhoneCronService {
  constructor(private readonly guard: BookingPhoneGuardService) {}

  @ExclusiveCron('0 25 3 * * *')
  async clearOldIps(): Promise<number> {
    return this.guard.clearOldIps();
  }
}
