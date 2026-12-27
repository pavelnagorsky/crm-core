import { ApiProperty } from '@nestjs/swagger';
import { IsNotEmpty, IsString, MaxLength } from 'class-validator';
import { TrimString } from '../../../shared/transforms/trim-string.transform.js';

export class RequestTextDto {
  @ApiProperty({ minLength: 1, maxLength: 5000, description: 'Plain text' })
  @TrimString()
  @IsString()
  @IsNotEmpty()
  @MaxLength(5000)
  text: string;
}
