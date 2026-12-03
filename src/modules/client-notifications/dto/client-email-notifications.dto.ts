import { ApiProperty } from '@nestjs/swagger';
import { IsBoolean } from 'class-validator';

/**
 * Emails about staff changes and about certificates; emails about the client's own actions
 * always go.
 */
export class ClientEmailNotificationsDto {
  @ApiProperty({ type: Boolean })
  @IsBoolean()
  staffCreated: boolean;

  @ApiProperty({ type: Boolean })
  @IsBoolean()
  staffRescheduled: boolean;

  @ApiProperty({ type: Boolean })
  @IsBoolean()
  staffCancelled: boolean;

  @ApiProperty({
    type: Boolean,
    description:
      'Payment with a certificate, to the client of the certificate (default on)',
  })
  @IsBoolean()
  certificateRedeemed: boolean;

  @ApiProperty({
    type: Boolean,
    description:
      'The certificate expires in 14 days, to the client of the certificate (default on)',
  })
  @IsBoolean()
  certificateExpiring: boolean;
}
