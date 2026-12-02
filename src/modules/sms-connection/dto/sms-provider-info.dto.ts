import { ApiProperty } from '@nestjs/swagger';
import { SmsProviderKind } from '@prisma/client';
import { SmsProviderInfo } from '../interfaces/sms-provider-info.interface.js';

export class SmsProviderInfoDto {
  @ApiProperty({ enum: SmsProviderKind, enumName: 'SmsProviderKind' })
  provider: SmsProviderKind;

  @ApiProperty({ type: String })
  name: string;

  @ApiProperty({
    type: String,
    description: 'The cabinet page where the login and the secret are found',
  })
  cabinetUrl: string;

  @ApiProperty({ type: String })
  loginLabel: string;

  @ApiProperty({ type: String })
  secretLabel: string;

  @ApiProperty({ type: String })
  hint: string;

  @ApiProperty({
    type: Boolean,
    description: 'Show the secret while typed (the RocketSMS md5 hash)',
  })
  secretVisible: boolean;

  static fromInfo(this: void, info: SmsProviderInfo): SmsProviderInfoDto {
    return { ...info };
  }
}
