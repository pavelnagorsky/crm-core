import { ApiProperty } from '@nestjs/swagger';

export class CertificateSendChannelsDto {
  @ApiProperty({
    type: Boolean,
    description: 'SMS are connected at the location. Without them the window says that SMS are not connected at this location instead of the phone field.',
  })
  sms: boolean;
}
