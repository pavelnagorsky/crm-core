import { ApiProperty } from '@nestjs/swagger';

/** Default texts by SmsMessageKind, for «Вернуть исходный». */
export class SmsDefaultTextsDto {
  @ApiProperty({ type: String })
  SELF_BOOKED: string;

  @ApiProperty({ type: String })
  SELF_RESCHEDULED: string;

  @ApiProperty({ type: String })
  REQUEST_CONFIRMED: string;

  @ApiProperty({ type: String })
  STAFF_CREATED: string;

  @ApiProperty({ type: String })
  STAFF_RESCHEDULED: string;

  @ApiProperty({ type: String })
  STAFF_CANCELLED: string;

  @ApiProperty({ type: String })
  REMINDER: string;

  @ApiProperty({ type: String })
  REVIEW_REQUEST: string;

  @ApiProperty({ type: String })
  SESSION_STAFF_CHANGED: string;

  @ApiProperty({ type: String })
  SESSION_CANCELLED: string;

  @ApiProperty({ type: String })
  WAITLIST_ENROLLED: string;

  @ApiProperty({ type: String })
  SERIES_ENROLLED: string;

  @ApiProperty({ type: String })
  SERIES_CHANGED: string;

  @ApiProperty({ type: String })
  SERIES_ENDED: string;

  @ApiProperty({ type: String })
  SERIES_LEFT: string;

  @ApiProperty({ type: String })
  CERTIFICATE_LINK: string;

  @ApiProperty({ type: String })
  CERTIFICATE_REDEEMED: string;

  @ApiProperty({ type: String })
  CERTIFICATE_EXPIRING: string;

  @ApiProperty({ type: String })
  ABONEMENT_EXPIRING: string;

  @ApiProperty({ type: String })
  BONUS_EARNED: string;

  @ApiProperty({ type: String })
  BONUS_REFERRAL: string;

  @ApiProperty({ type: String })
  BONUS_EXPIRING: string;

  @ApiProperty({ type: String })
  LEVEL_UP: string;

  @ApiProperty({ type: String })
  LEVEL_EXPIRING: string;
}
