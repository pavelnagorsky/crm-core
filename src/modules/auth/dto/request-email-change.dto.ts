import { ApiProperty } from '@nestjs/swagger';
import { IsEmail, IsNotEmpty, IsString, MaxLength } from 'class-validator';
import { NormalizeEmail } from '../../../shared/decorators/normalize-email.decorator.js';

export class RequestEmailChangeDto {
  @ApiProperty({ type: String, description: 'The new email' })
  @NormalizeEmail()
  @IsEmail()
  @MaxLength(60)
  email: string;

  @ApiProperty({ type: String, description: 'The current password' })
  @IsString()
  @IsNotEmpty()
  @MaxLength(50)
  password: string;
}
