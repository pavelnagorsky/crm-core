import { ApiProperty } from '@nestjs/swagger';
import { IsString, Length } from 'class-validator';

export class PaymentLinkTokenDto {
  @ApiProperty({ description: 'What stands after `#` in the link' })
  @IsString()
  @Length(64, 64)
  token: string;
}
