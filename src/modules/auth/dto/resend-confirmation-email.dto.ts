import { ApiProperty } from '@nestjs/swagger';
import { IsEmail, MaxLength } from 'class-validator';
import { NormalizeEmail } from '../../../shared/decorators/normalize-email.decorator.js';

export class ResendConfirmationEmailDto {
  @ApiProperty({ type: String })
  @NormalizeEmail()
  @IsEmail()
  @MaxLength(254)
  email: string;
}
