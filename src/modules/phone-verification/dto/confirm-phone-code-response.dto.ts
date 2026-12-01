import { ApiProperty } from '@nestjs/swagger';

export class ConfirmPhoneCodeResponseDto {
  @ApiProperty({ type: Boolean })
  verified: boolean;
}
