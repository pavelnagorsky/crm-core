import { ApiProperty } from '@nestjs/swagger';
import { IsEmail, IsString, MaxLength } from 'class-validator';
import { NormalizeEmail } from '../../../shared/decorators/normalize-email.decorator.js';

export class LoginDto {
  @ApiProperty({ type: String })
  @NormalizeEmail()
  @IsEmail()
  email: string;

  @ApiProperty({ type: String })
  @IsString()
  @MaxLength(50)
  password: string;
}
