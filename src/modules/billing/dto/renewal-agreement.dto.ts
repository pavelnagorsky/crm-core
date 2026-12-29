import { ApiProperty } from '@nestjs/swagger';
import { IsNotEmpty, IsString, MaxLength } from 'class-validator';
import { IsPositivePrice } from '../../../shared/decorators/is-price.decorator.js';

/** An owner agrees to be charged by itself. */
export class RenewalAgreementDto {
  @IsPositivePrice('The amount of the next charge the owner has seen')
  expectedAmount: string;

  @ApiProperty({
    maxLength: 32,
    example: '2026-12-30',
    description: 'The version of the text next to the button',
  })
  @IsString()
  @IsNotEmpty()
  @MaxLength(32)
  consentVersion: string;
}
