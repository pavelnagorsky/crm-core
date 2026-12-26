import { ApiProperty } from '@nestjs/swagger';
import { IsNotEmpty, IsString, MaxLength } from 'class-validator';
import { TrimString } from '../../../shared/transforms/trim-string.transform.js';

export class StopClientBotDto {
  @ApiProperty({ maxLength: 500, description: 'The owner reads it' })
  @TrimString()
  @IsString()
  @IsNotEmpty()
  @MaxLength(500)
  reason: string;
}
