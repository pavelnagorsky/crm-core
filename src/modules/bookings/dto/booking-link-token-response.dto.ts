import { ApiProperty } from '@nestjs/swagger';

export class BookingLinkTokenResponseDto {
  @ApiProperty({
    type: String,
    description:
      'A fresh booking management token, as in /booking/manage#token=',
  })
  token: string;
}
