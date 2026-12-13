import { Module } from '@nestjs/common';
import { MailingAvailabilityFacade } from './mailing-availability.facade.js';

/** Whether a brand sends mailings, for the booking management page (docs/mailings-api.md, section 6). */
@Module({
  providers: [MailingAvailabilityFacade],
  exports: [MailingAvailabilityFacade],
})
export class MailingAvailabilityModule {}
