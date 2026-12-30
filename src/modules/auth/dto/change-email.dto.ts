import { ApiProperty } from '@nestjs/swagger';
import { IsString, Matches } from 'class-validator';
import regularExpressions from '../../../shared/regular-expressions.js';

export class ChangeEmailDto {
  @ApiProperty({ type: String, description: 'The code sent to the new email' })
  @IsString()
  @Matches(regularExpressions.accountCode)
  code: string;
}
