import { ApiProperty } from '@nestjs/swagger';

export class SnoozedUntilDto {
  @ApiProperty({
    type: String,
    format: 'date-time',
    description: 'May be earlier than asked: not later than the end of access',
  })
  until: Date;
}
