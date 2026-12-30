import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import {
  IsNotEmpty,
  IsOptional,
  IsString,
  Matches,
  MaxLength,
  ValidateIf,
} from 'class-validator';
import regularExpressions from '../../../shared/regular-expressions.js';

export class ChangePasswordDto {
  @ApiPropertyOptional({ type: String, description: 'Required without a code' })
  @ValidateIf((dto: ChangePasswordDto) => !dto.code)
  @IsString()
  @IsNotEmpty()
  @MaxLength(50)
  currentPassword?: string;

  @ApiPropertyOptional({
    type: String,
    description:
      'The code of POST /auth/reset-password-request: for an account without a password or with a forgotten one',
  })
  @IsOptional()
  @IsString()
  @Matches(regularExpressions.accountCode)
  code?: string;

  @ApiProperty({ type: String })
  @IsString()
  @MaxLength(50)
  @Matches(regularExpressions.password)
  password: string;
}
