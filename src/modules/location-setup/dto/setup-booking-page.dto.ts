import { ApiProperty } from '@nestjs/swagger';
import { BookingChannelStatus } from '../../booking-channels/enums/booking-channel-status.enum.js';
import { BookingPageScope } from '../../booking-channels/enums/booking-page-scope.enum.js';
import { BookingPublishBlocker } from '../../booking-channels/enums/booking-publish-blocker.enum.js';

/**
 * The page of the launch screen: the own published page of the location, else the published network
 * page it is in, else the draft of its own page.
 */
export class SetupBookingPageDto {
  @ApiProperty({ type: String, format: 'uuid' })
  id: string;

  @ApiProperty({ type: String })
  slug: string;

  @ApiProperty({ enum: BookingPageScope, enumName: 'BookingPageScope' })
  scope: BookingPageScope;

  @ApiProperty({
    type: String,
    description: 'Path of the location link after /b/: `slug`, or `slug/bookingSlug` in a network page',
  })
  path: string;

  @ApiProperty({ enum: BookingChannelStatus, enumName: 'BookingChannelStatus' })
  status: BookingChannelStatus;

  @ApiProperty({
    enum: BookingPublishBlocker,
    enumName: 'BookingPublishBlocker',
    nullable: true,
    description: 'Why publishing is refused now; null when it is allowed',
  })
  publishBlocker: BookingPublishBlocker | null;
}
