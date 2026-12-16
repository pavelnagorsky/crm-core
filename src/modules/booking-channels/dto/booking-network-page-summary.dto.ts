import { ApiProperty } from '@nestjs/swagger';
import { BookingChannelStatus } from '../enums/booking-channel-status.enum.js';
import { BookingNetworkPageSummary } from '../interfaces/booking-network-page-summary.interface.js';

/** The network page of the brand as a location of the brand sees it. */
export class BookingNetworkPageSummaryDto {
  @ApiProperty({ type: String, format: 'uuid' })
  id: string;

  @ApiProperty({ type: String })
  title: string;

  @ApiProperty({ type: String })
  slug: string;

  @ApiProperty({ enum: BookingChannelStatus, enumName: 'BookingChannelStatus' })
  status: BookingChannelStatus;

  @ApiProperty({ type: Number, minimum: 0, description: 'Active locations of the page' })
  locationCount: number;

  @ApiProperty({ type: Boolean, description: 'The location of the route is one of them' })
  includesLocation: boolean;

  static from(summary: BookingNetworkPageSummary): BookingNetworkPageSummaryDto {
    const dto = new BookingNetworkPageSummaryDto();
    dto.id = summary.page.id;
    dto.title = summary.page.title;
    dto.slug = summary.page.slug;
    dto.status = summary.page.status;
    dto.locationCount = summary.locationCount;
    dto.includesLocation = summary.includesLocation;
    return dto;
  }
}
