import { ApiProperty } from '@nestjs/swagger';

/** The paid days of the current plan, counted again as days of the chosen one. */
export class ConvertedRemainderDto {
  @ApiProperty({ type: String, format: 'date-time', description: 'Exclusive' })
  paidUntilBefore: Date;

  @ApiProperty({ type: String, format: 'date-time', description: 'Exclusive' })
  paidUntilAfter: Date;
}
