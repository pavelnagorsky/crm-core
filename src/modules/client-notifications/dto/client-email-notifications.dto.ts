import { ApiProperty } from '@nestjs/swagger';
import { IsBoolean } from 'class-validator';

/**
 * Emails about staff changes, certificates, abonements, bonuses and levels; emails about the client's own actions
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

  @ApiProperty({
    type: Boolean,
    description:
      'The abonement expires in 14 days with visits left, to the client of the abonement (default on)',
  })
  @IsBoolean()
  abonementExpiring: boolean;

  @ApiProperty({
    type: Boolean,
    description: 'Bonuses for a purchase or the first visit (default off), to the client of the bonus account',
  })
  @IsBoolean()
  bonusEarned: boolean;

  @ApiProperty({
    type: Boolean,
    description: 'Bonuses for a referral (default on), to the client of the bonus account',
  })
  @IsBoolean()
  bonusReferral: boolean;

  @ApiProperty({
    type: Boolean,
    description: 'Bonuses burn in 14 days without visits (default on), to the client of the bonus account',
  })
  @IsBoolean()
  bonusExpiring: boolean;

  @ApiProperty({
    type: Boolean,
    description: 'A higher level (default on), to the client of the bonus account',
  })
  @IsBoolean()
  levelUp: boolean;

  @ApiProperty({
    type: Boolean,
    description: 'The level ends in 14 days (default on), to the client of the bonus account',
  })
  @IsBoolean()
  levelExpiring: boolean;
}
