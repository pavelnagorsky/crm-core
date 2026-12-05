import { ApiProperty } from '@nestjs/swagger';
import { AbonementReleasePreviewItem } from '../../bookings/interfaces/abonement-release-preview-item.interface.js';
import { AbonementReleasePreviewBookingDto } from './abonement-release-preview-booking.dto.js';

export class AbonementReleasePreviewDto {
  @ApiProperty({ type: () => AbonementReleasePreviewBookingDto, isArray: true })
  bookings: AbonementReleasePreviewBookingDto[];

  static fromItems(this: void, items: AbonementReleasePreviewItem[]): AbonementReleasePreviewDto {
    return {
      bookings: items.map((item) => ({
        bookingId: item.bookingId,
        startAt: item.startAt,
        serviceTitle: item.serviceTitle,
        staffName: item.staffName,
      })),
    };
  }
}
