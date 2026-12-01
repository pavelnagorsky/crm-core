import { ApiProperty } from '@nestjs/swagger';
import { IsString, Matches } from 'class-validator';
import { IsPhone } from '../../../shared/decorators/is-phone.decorator.js';
import regularExpressions from '../../../shared/regular-expressions.js';

export class ConfirmPhoneCodeDto {
  @IsPhone()
  phone: string;

  @ApiProperty({ type: String, example: '4829' })
  @IsString()
  @Matches(regularExpressions.smsCode)
  code: string;
}
