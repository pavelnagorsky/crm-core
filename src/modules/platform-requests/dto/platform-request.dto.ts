import { ApiProperty } from '@nestjs/swagger';
import {
  PlatformRequestChannel,
  PlatformRequestKind,
  PlatformRequestStatus,
} from '@prisma/client';
import { MESSAGE_PREVIEW_LENGTH } from '../constants/platform-requests.constants.js';
import { RequestListItem } from '../interfaces/request-list-item.interface.js';
import { PlatformRequestRefDto } from './platform-request-ref.dto.js';

export class PlatformRequestDto {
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
    description: 'Which form of the site',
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
    description: 'As the person called themselves in the form or in Telegram',
  })
  name: string | null;

  @ApiProperty({ type: String, nullable: true })
  company: string | null;

  @ApiProperty({
    type: String,
    nullable: true,
    description: 'Where a reply goes',
  })
  email: string | null;

  @ApiProperty({ type: String, nullable: true })
  phone: string | null;

  @ApiProperty({
    type: String,
    nullable: true,
    description:
      'The list has only the start. Null for Telegram: the text stays there',
  })
  message: string | null;

  @ApiProperty({
    type: () => PlatformRequestRefDto,
    nullable: true,
    description: 'The account of the author',
  })
  user: PlatformRequestRefDto | null;

  @ApiProperty({ type: () => PlatformRequestRefDto, nullable: true })
  business: PlatformRequestRefDto | null;

  @ApiProperty({ description: 'How many files came with the request' })
  attachments: number;

  @ApiProperty({
    type: String,
    format: 'date-time',
    nullable: true,
    description: 'Since when the client waits for us; null: nobody waits',
  })
  waitingSince: Date | null;

  @ApiProperty({ type: String, format: 'date-time', nullable: true })
  resolvedAt: Date | null;

  @ApiProperty({ type: String, format: 'date-time' })
  createdAt: Date;

  static fromItem(item: RequestListItem): PlatformRequestDto {
    return Object.assign(new PlatformRequestDto(), {
      ...PlatformRequestDto.fields(item),
      message: item.request.message?.slice(0, MESSAGE_PREVIEW_LENGTH) ?? null,
    });
  }

  protected static fields({
    request,
    user,
    business,
    attachments,
  }: RequestListItem) {
    return {
      id: request.id,
      channel: request.channel,
      kind: request.kind,
      status: request.status,
      name: request.name,
      company: request.company,
      email: request.email,
      phone: request.phone,
      message: request.message,
      user,
      business,
      attachments,
      waitingSince: request.waitingSince,
      resolvedAt: request.resolvedAt,
      createdAt: request.createdAt,
    };
  }
}
