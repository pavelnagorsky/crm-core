import { ApiProperty } from '@nestjs/swagger';
import { ClientReplyStatus } from '../enums/client-reply-status.enum.js';

export class ClientReplyResultDto {
  @ApiProperty({ enum: ClientReplyStatus, enumName: 'ClientReplyStatus' })
  status: ClientReplyStatus;
}
