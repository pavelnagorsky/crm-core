import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsInt, IsOptional, IsPositive, IsUUID } from 'class-validator';

export class OpenClientCardDto {
  @ApiProperty({ format: 'uuid' })
  @IsUUID()
  brandId: string;

  @ApiPropertyOptional({
    description:
      'The message the button is in: the client is shown there. Absent, or a message with a card sent to the person: a new message',
  })
  @IsOptional()
  @IsInt()
  @IsPositive()
  messageId?: number;
}
