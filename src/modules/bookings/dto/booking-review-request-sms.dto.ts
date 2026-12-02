import { ApiProperty } from '@nestjs/swagger';
import { SmsMessage, SmsMessageStatus } from '@prisma/client';

/** The review request SMS of a visit. */
export class BookingReviewRequestSmsDto {
  @ApiProperty({ enum: SmsMessageStatus, enumName: 'SmsMessageStatus' })
  status: SmsMessageStatus;

  @ApiProperty({
    type: String,
    format: 'date-time',
    description:
      'When it was sent; while not sent, when it goes out (night already taken into account)',
  })
  at: string;

  static fromEntity(this: void, sms: SmsMessage): BookingReviewRequestSmsDto {
    return {
      status: sms.status,
      at: (sms.sentAt ?? sms.sendAt).toISOString(),
    };
  }
}
