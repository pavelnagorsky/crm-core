import { ApiProperty } from '@nestjs/swagger';
import { StaffNotificationKind } from '@prisma/client';

/** ABONEMENTS_EXPIRING: abonements sold by the location expire in 14 days. */
export class StaffNotificationAbonementsDataDto {
  @ApiProperty({ enum: [StaffNotificationKind.ABONEMENTS_EXPIRING] })
  kind: typeof StaffNotificationKind.ABONEMENTS_EXPIRING;

  @ApiProperty({ type: Number, example: 3 })
  count: number;

  @ApiProperty({
    type: Number,
    example: 7,
    description: 'Free visits left on them',
  })
  visits: number;

  @ApiProperty({
    type: String,
    format: 'date',
    example: '2026-12-18',
    description: 'The latest expiry among them, location calendar day',
  })
  until: string;
}
