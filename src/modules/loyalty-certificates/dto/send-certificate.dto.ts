import { ApiProperty } from '@nestjs/swagger';
import { IsEmail, IsOptional, MaxLength } from 'class-validator';
import { IsOptionalPhone } from '../../../shared/decorators/is-phone.decorator.js';
import { NormalizeEmail } from '../../../shared/decorators/normalize-email.decorator.js';

export class SendCertificateDto {
  @IsOptionalPhone()
  phone?: string | null;

  @ApiProperty({ type: String, required: false, nullable: true })
  @IsOptional()
  @NormalizeEmail()
  @IsEmail()
  @MaxLength(254)
  email?: string | null;
}
