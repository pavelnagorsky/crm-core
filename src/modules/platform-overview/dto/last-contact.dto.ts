import { ApiProperty } from '@nestjs/swagger';
import { LastContactKind } from '../enums/last-contact-kind.enum.js';

export class LastContactDto {
  @ApiProperty({ enum: LastContactKind, enumName: 'LastContactKind' })
  kind: LastContactKind;

  @ApiProperty({ type: String, format: 'date-time' })
  at: Date;
}
