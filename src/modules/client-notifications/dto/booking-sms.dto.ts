import { ApiProperty } from '@nestjs/swagger';
import { SmsMessage, SmsMessageKind, SmsMessageStatus } from '@prisma/client';

/** An SMS of a booking, shown in the booking card. */
export class BookingSmsDto {
  @ApiProperty({ enum: SmsMessageKind, enumName: 'SmsMessageKind' })
  kind: SmsMessageKind;

  @ApiProperty({ enum: SmsMessageStatus, enumName: 'SmsMessageStatus' })
  status: SmsMessageStatus;

  @ApiProperty({ type: String, format: 'date-time', nullable: true })
  sentAt: string | null;

  @ApiProperty({ type: String, format: 'date-time', nullable: true })
  finishedAt: string | null;

  static fromEntity(this: void, message: SmsMessage): BookingSmsDto {
    return {
      kind: message.kind,
      status: message.status,
      sentAt: message.sentAt?.toISOString() ?? null,
      finishedAt: message.finishedAt?.toISOString() ?? null,
    };
  }
}
