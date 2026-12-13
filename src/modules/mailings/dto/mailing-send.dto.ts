import { ApiProperty } from '@nestjs/swagger';
import { MailingSkipReason } from '@prisma/client';
import { MailingSendRowStatus } from '../enums/mailing-send-row-status.enum.js';
import { MailingSendBookingDto } from './mailing-send-booking.dto.js';
import { MailingSendClientDto } from './mailing-send-client.dto.js';
import { MailingSendSourceDto } from './mailing-send-source.dto.js';

export class MailingSendDto {
  @ApiProperty({ type: String, format: 'uuid' })
  id: string;

  @ApiProperty({ type: String, format: 'date-time' })
  sendAt: string;

  @ApiProperty({ type: MailingSendClientDto })
  client: MailingSendClientDto;

  @ApiProperty({ type: MailingSendSourceDto })
  source: MailingSendSourceDto;

  @ApiProperty({ type: String, format: 'uuid', nullable: true })
  locationId: string | null;

  @ApiProperty({ type: String, nullable: true })
  locationName: string | null;

  @ApiProperty({ enum: MailingSendRowStatus, enumName: 'MailingSendRowStatus', description: 'CANCELLED: the SMS was dropped before sending (the client booked or opted out)' })
  status: MailingSendRowStatus;

  @ApiProperty({ enum: MailingSkipReason, enumName: 'MailingSkipReason', nullable: true })
  skipReason: MailingSkipReason | null;

  @ApiProperty({ type: String, nullable: true })
  smsErrorCode: string | null;

  @ApiProperty({ type: MailingSendBookingDto, nullable: true })
  booking: MailingSendBookingDto | null;
}
