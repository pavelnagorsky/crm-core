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
      'Slug of a published booking page of the location, for the "Записаться" button; null when there is none or the location takes no public bookings',
  })
  bookingPageSlug: string | null;
}
