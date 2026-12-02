import { ApiProperty } from '@nestjs/swagger';
import { IsEmail, IsString, Matches, MaxLength } from 'class-validator';
import { NormalizeEmail } from '../../../shared/decorators/normalize-email.decorator.js';
import regularExpressions from '../../../shared/regular-expressions.js';

export class ResetPasswordDto {
  @ApiProperty({ type: String })
  @NormalizeEmail()
  @IsEmail()
  @MaxLength(60)
  email: string;

  @ApiProperty({ type: String })
  @IsString()
  @Matches(regularExpressions.passwordResetCode)
  code: string;

  @ApiProperty({ type: String })
  @IsString()
  @MaxLength(50)
  @Matches(regularExpressions.password)
  password: string;
}
