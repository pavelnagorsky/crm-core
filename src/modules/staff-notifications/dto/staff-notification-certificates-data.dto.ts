import { ApiProperty } from '@nestjs/swagger';
import { StaffNotificationKind } from '@prisma/client';

/** CERTIFICATES_EXPIRING: certificates sold by the location expire in 14 days. */
export class StaffNotificationCertificatesDataDto {
  @ApiProperty({ enum: [StaffNotificationKind.CERTIFICATES_EXPIRING] })
  kind: typeof StaffNotificationKind.CERTIFICATES_EXPIRING;

  @ApiProperty({ type: Number, example: 2 })
  count: number;

  @ApiProperty({
    type: String,
    example: '150.00',
    description: 'Sum of the balances',
  })
  balance: string;

  @ApiProperty({ type: String, example: 'BYN' })
  currency: string;

  @ApiProperty({
    type: String,
    format: 'date',
    example: '2026-12-18',
    description: 'The latest expiry among them, location calendar day',
  })
  until: string;
}
