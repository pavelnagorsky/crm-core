import { ApiProperty } from '@nestjs/swagger';

export class CertificateSendChannelsDto {
  @ApiProperty({
    type: Boolean,
    description: 'SMS are connected at the location. Without them the window shows «SMS не подключены в этом филиале» instead of the phone field.',
  })
  sms: boolean;
}
