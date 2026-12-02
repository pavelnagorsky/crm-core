import { ApiProperty } from '@nestjs/swagger';
import {
  SmsMessage,
  SmsMessageKind,
  SmsMessageStatus,
  SmsProviderKind,
} from '@prisma/client';

/** A row of the SMS log. */
export class SmsMessageDto {
  @ApiProperty({ type: String, format: 'uuid' })
  id: string;

  @ApiProperty({ enum: SmsMessageKind, enumName: 'SmsMessageKind' })
  kind: SmsMessageKind;

  @ApiProperty({ enum: SmsMessageStatus, enumName: 'SmsMessageStatus' })
  status: SmsMessageStatus;

  @ApiProperty({
    type: String,
    nullable: true,
    description:
      'Why it was not sent: SmsErrorCode of the service (NO_MONEY, BAD_PHONE, BAD_SENDER, BLOCKED, UNAVAILABLE, OTHER) or ours (AUTH_FAILED, NO_SENDER)',
  })
  errorCode: string | null;

  @ApiProperty({ type: String, example: '+375291112233' })
  phone: string;

  @ApiProperty({ type: String, nullable: true, description: 'Null for TEST' })
  clientName: string | null;

  @ApiProperty({ type: String, format: 'uuid', nullable: true })
  bookingId: string | null;

  @ApiProperty({
    type: String,
    format: 'date-time',
    nullable: true,
    description: 'Current start of the booking',
  })
  bookingStartAt: string | null;

  @ApiProperty({ type: String })
  text: string;

  @ApiProperty({ type: Number })
  segments: number;

  @ApiProperty({ enum: SmsProviderKind, enumName: 'SmsProviderKind' })
  provider: SmsProviderKind;

  @ApiProperty({
    type: String,
    format: 'date-time',
    description: 'When it goes out, night already taken into account',
  })
  sendAt: string;

  @ApiProperty({ type: String, format: 'date-time', nullable: true })
  sentAt: string | null;

  @ApiProperty({
    type: String,
    format: 'date-time',
    nullable: true,
    description: 'When the final status came',
  })
  finishedAt: string | null;

  @ApiProperty({ type: String, format: 'date-time' })
  createdAt: string;

  static fromEntity(
    this: void,
    message: SmsMessage & { booking?: { startAt: Date } | null },
  ): SmsMessageDto {
    return {
      id: message.id,
      kind: message.kind,
      status: message.status,
      errorCode: message.errorCode,
      phone: message.phone,
      clientName: message.clientName,
      bookingId: message.bookingId,
      bookingStartAt: message.booking?.startAt.toISOString() ?? null,
      text: message.text,
      segments: message.segments,
      provider: message.provider,
      sendAt: message.sendAt.toISOString(),
      sentAt: message.sentAt?.toISOString() ?? null,
      finishedAt: message.finishedAt?.toISOString() ?? null,
      createdAt: message.createdAt.toISOString(),
    };
  }
}
