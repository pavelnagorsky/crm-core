import { ApiProperty } from '@nestjs/swagger';
import { SmsSenderDto } from './sms-sender.dto.js';

export class CheckSmsConnectionResponseDto {
  @ApiProperty({ type: () => SmsSenderDto, isArray: true })
  senders: SmsSenderDto[];
}
