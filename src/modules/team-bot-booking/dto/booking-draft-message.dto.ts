import { ApiProperty } from '@nestjs/swagger';
import { IsInt, IsPositive } from 'class-validator';

export class BookingDraftMessageDto {
  @ApiProperty({ description: 'The message that shows the step now' })
  @IsInt()
  @IsPositive()
  messageId: number;
}
