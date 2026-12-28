import { ApiProperty } from '@nestjs/swagger';
import {
  PlatformRequest,
  PlatformRequestChannel,
  PlatformRequestKind,
  PlatformRequestStatus,
} from '@prisma/client';
import { MESSAGE_PREVIEW_LENGTH } from '../constants/platform-requests.constants.js';

export class PreviousRequestDto {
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

  @ApiProperty({
    enum: PlatformRequestStatus,
    enumName: 'PlatformRequestStatus',
  })
  status: PlatformRequestStatus;

  @ApiProperty({
    type: String,
    nullable: true,
    description: 'The start of the message',
  })
  message: string | null;

  @ApiProperty({ type: String, format: 'date-time' })
  createdAt: Date;

  static fromEntity(request: PlatformRequest): PreviousRequestDto {
    return Object.assign(new PreviousRequestDto(), {
      id: request.id,
      channel: request.channel,
      kind: request.kind,
      status: request.status,
      message: request.message?.slice(0, MESSAGE_PREVIEW_LENGTH) ?? null,
      createdAt: request.createdAt,
    });
  }
}
