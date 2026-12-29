import { ApiProperty } from '@nestjs/swagger';
import { IsNotEmpty, IsString, MaxLength } from 'class-validator';
import { TrimString } from '../../../shared/transforms/trim-string.transform.js';

export class CloseMoneyDto {
  @ApiProperty({ maxLength: 2000, description: 'Why nothing has to be done' })
  @TrimString()
  @IsString()
  @IsNotEmpty()
  @MaxLength(2000)
  comment: string;
}
