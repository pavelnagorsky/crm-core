import { ApiProperty } from '@nestjs/swagger';
import { StaffKind } from '@prisma/client';

/** A service of a visit. */
export class GuestVisitItemDto {
  @ApiProperty({ type: String, format: 'uuid' })
  serviceId: string;

  @ApiProperty({ type: String, format: 'uuid' })
  staffId: string;

  @ApiProperty({ type: String })
  serviceTitle: string;

  @ApiProperty({
    type: String,
    nullable: true,
    description:
      'Null when the booking page of the location does not name its staff or resources',
  })
  staffName: string | null;

  @ApiProperty({ enum: StaffKind, enumName: 'StaffKind' })
  staffKind: StaffKind;

  @ApiProperty({ type: Number, description: 'Minutes' })
  serviceDuration: number;

  @ApiProperty({
    type: Boolean,
    description: 'The line of the client; false - of a guest of the company',
  })
  clientShare: boolean;

  @ApiProperty({ type: Number })
  people: number;

  @ApiProperty({ type: String, nullable: true, description: 'Service photo' })
  imageUrl: string | null;
}
