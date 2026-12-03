import { ApiProperty } from '@nestjs/swagger';

export class ConfirmPhoneCodeResponseDto {
  @ApiProperty({ type: Boolean })
  verified: boolean;

  @ApiProperty({
    type: String,
    description:
      'Signed proof of the confirmed phone for 90 days. The booking form keeps it in the browser and sends it as X-Phone-Token to open the personal data of this phone (GET public/locations/:locationId/loyalty/me)',
  })
  phoneToken: string;
}
