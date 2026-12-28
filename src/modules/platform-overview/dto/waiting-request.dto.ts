import { ApiProperty } from '@nestjs/swagger';
import {
  PlatformRequest,
  PlatformRequestChannel,
  PlatformRequestKind,
} from '@prisma/client';
import { MESSAGE_PREVIEW_LENGTH } from '../../platform-requests/constants/platform-requests.constants.js';

/** What a line of «Требует внимания» says about a request. */
export class WaitingRequestDto {
  @ApiProperty({ format: 'uuid' })
  id: string;

  @ApiProperty({
    enum: PlatformRequestChannel,
    enumName: 'PlatformRequestChannel',
  })
  channel: PlatformRequestChannel;

  @ApiProperty({
    enum: PlatformRequestKind,
    enumName: 'PlatformRequestKind',
    nullable: true,
  })
  kind: PlatformRequestKind | null;

  @ApiProperty({ type: String, nullable: true })
  name: string | null;

  @ApiProperty({ type: String, nullable: true })
  company: string | null;

  @ApiProperty({ type: String, nullable: true })
  email: string | null;

  @ApiProperty({ type: String, nullable: true })
  phone: string | null;

  @ApiProperty({
    type: String,
    nullable: true,
    description: 'The start of the message',
  })
  message: string | null;

  static fromRequest(request: PlatformRequest): WaitingRequestDto {
    return Object.assign(new WaitingRequestDto(), {
      id: request.id,
      channel: request.channel,
      kind: request.kind,
      name: request.name,
      company: request.company,
      email: request.email,
      phone: request.phone,
      message: request.message?.slice(0, MESSAGE_PREVIEW_LENGTH) ?? null,
    });
  }
}
