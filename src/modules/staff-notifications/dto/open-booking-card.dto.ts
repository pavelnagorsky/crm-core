import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsInt, IsOptional, IsPositive, IsUUID } from 'class-validator';

export class OpenBookingCardDto {
  @ApiProperty({ format: 'uuid' })
  @IsUUID()
  bookingId: string;

  @ApiPropertyOptional({
    description:
      'The message the button is in: the booking is shown there. Absent, or a message with a card sent to the person: a new message',
  })
  @IsOptional()
  @IsInt()
  @IsPositive()
  messageId?: number;

  @ApiPropertyOptional({
    format: 'uuid',
    description: 'The client whose card the button is on, to go back to it',
  })
  @IsOptional()
  @IsUUID()
  clientId?: string;

  @ApiPropertyOptional({
    format: 'uuid',
    description: 'The master whose day the button is on, to go back to it',
  })
  @IsOptional()
  @IsUUID()
  staffId?: string;
}
