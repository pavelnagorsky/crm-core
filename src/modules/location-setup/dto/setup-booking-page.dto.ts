import { ApiProperty } from '@nestjs/swagger';
import { BookingChannelStatus } from '../../booking-channels/enums/booking-channel-status.enum.js';
import { BookingPublishBlocker } from '../enums/booking-publish-blocker.enum.js';

export class SetupBookingPageDto {
  @ApiProperty({ type: String, format: 'uuid' })
  id: string;

  @ApiProperty({ type: String })
  slug: string;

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
