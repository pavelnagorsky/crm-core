import { ApiProperty } from '@nestjs/swagger';
import { IsEmail, MaxLength } from 'class-validator';
import { NormalizeEmail } from '../../../shared/decorators/normalize-email.decorator.js';

export class ResetPasswordRequestDto {
  @ApiProperty({ type: String })
  @NormalizeEmail()
  @IsEmail()
  @MaxLength(60)
  email: string;
}
