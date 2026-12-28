import { ApiProperty } from '@nestjs/swagger';
import { SmsMessageKind, SmsMessageStatus } from '@prisma/client';
import { phoneTail } from '../../../shared/phone/phone-text.js';
import { PlatformSmsPage } from '../interfaces/platform-sms-page.interface.js';
import { PlatformSmsRow } from '../interfaces/platform-sms-row.interface.js';
import { PlatformSmsBusinessDto } from './platform-sms-business.dto.js';

export class PlatformSmsDto {
  @ApiProperty({ format: 'uuid' })
  id: string;

  @ApiProperty({
    example: '+375 29 ···-45-67',
    description: 'The rest is hidden: it is a client of the business',
  })
  phone: string;

  @ApiProperty({ type: () => PlatformSmsBusinessDto })
  business: PlatformSmsBusinessDto;

  @ApiProperty({
    enum: SmsMessageKind,
    enumName: 'SmsMessageKind',
    nullable: true,
    description: 'Null for a phone code: Klendo sends it',
  })
  kind: SmsMessageKind | null;

  @ApiProperty({ enum: SmsMessageStatus, enumName: 'SmsMessageStatus' })
  status: SmsMessageStatus;

  @ApiProperty({
    type: String,
    nullable: true,
    description: 'Why the service refused it',
  })
  errorCode: string | null;

  @ApiProperty({ type: Date })
  createdAt: Date;

  @ApiProperty({ type: Date, nullable: true })
  sentAt: Date | null;

  static fromRow(
    row: PlatformSmsRow,
    brandNames: PlatformSmsPage['brandNames'],
  ): PlatformSmsDto {
    return {
      id: row.id,
      phone: phoneTail(row.phone),
      business: { id: row.brandId, name: brandNames.get(row.brandId) ?? '' },
      kind: row.kind,
      status: row.status,
      errorCode: row.errorCode,
      createdAt: row.createdAt,
      sentAt: row.sentAt,
    };
  }
}
