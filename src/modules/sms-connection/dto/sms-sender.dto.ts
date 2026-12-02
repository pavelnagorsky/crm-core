import { ApiProperty } from '@nestjs/swagger';
import { SmsSender } from '../../../shared/sms/interfaces/sms-sender.interface.js';

export class SmsSenderDto {
  @ApiProperty({ type: String })
  name: string;

  @ApiProperty({
    type: Boolean,
    description: 'False: waits for registration, cannot be chosen',
  })
  ready: boolean;

  static fromSender(this: void, sender: SmsSender): SmsSenderDto {
    return { name: sender.name, ready: sender.ready };
  }
}
