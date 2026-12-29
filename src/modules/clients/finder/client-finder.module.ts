import { Module } from '@nestjs/common';
import { RateLimitModule } from '../../../shared/rate-limit/rate-limit.module.js';
import { BookingsAggregatesModule } from '../../bookings/aggregates/bookings-aggregates.module.js';
import { StaffModule } from '../../staff/staff.module.js';
import { LocationModule } from '../../location/location.module.js';
import { ChatClientSearchService } from './services/chat-client-search.service.js';
import { ClientFinderService } from './services/client-finder.service.js';
import { ClientPhoneAccessService } from './services/client-phone-access.service.js';

/** Finding a client in the chat of the team bot: a narrow search that gives no number the person may not see. */
@Module({
  imports: [
    BookingsAggregatesModule,
    LocationModule,
    RateLimitModule,
    StaffModule,
  ],
  providers: [
    ChatClientSearchService,
    ClientFinderService,
    ClientPhoneAccessService,
  ],
  exports: [
    ChatClientSearchService,
    ClientFinderService,
    ClientPhoneAccessService,
  ],
})
export class ClientFinderModule {}
