import { ApiProperty } from '@nestjs/swagger';
import { IsInt, IsUUID, Max, Min } from 'class-validator';
import { MAX_CHOICES } from '../rules/offer-choices.js';

export class AssistantChoiceDto {
  @ApiProperty({ format: 'uuid' })
  @IsUUID()
  requestId: string;

  @ApiProperty({ description: 'Number of the button, from 0' })
  @IsInt()
  @Min(0)
  @Max(MAX_CHOICES - 1)
  index: number;
}
