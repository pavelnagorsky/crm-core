import { ApiProperty } from '@nestjs/swagger';
import { IsString, MaxLength, MinLength } from 'class-validator';
import { TrimString } from '../../../shared/transforms/trim-string.transform.js';

export class PlatformSearchRequestDto {
  @ApiProperty({
    minLength: 2,
    description: 'A business, a person, a phone, a taxpayer or payment number',
  })
  @TrimString()
  @IsString()
  @MinLength(2)
  @MaxLength(100)
  q: string;
}
