import { ApiProperty } from '@nestjs/swagger';

export class PublicCertificateLocationDto {
  @ApiProperty({ type: String, format: 'uuid' })
  id: string;

  @ApiProperty({ type: String })
  name: string;

  @ApiProperty({ type: String, nullable: true })
  city: string | null;

  @ApiProperty({ type: String, nullable: true })
  addressLine: string | null;

  @ApiProperty({ type: String, nullable: true })
  phone: string | null;

  @ApiProperty({
    type: String,
    nullable: true,
    description:
      'Path of the booking of the location after /b/: the slug of its own published page, else `networkSlug/bookingSlug` in the published network page; null when there is none or the location takes no public bookings',
  })
  bookingPagePath: string | null;
}
