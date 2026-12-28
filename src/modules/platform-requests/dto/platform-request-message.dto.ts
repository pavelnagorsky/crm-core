import { ApiProperty } from '@nestjs/swagger';
import { PlatformRequestAuthor } from '@prisma/client';
import { ReplyDeliveryStatus } from '../enums/reply-delivery-status.enum.js';
import { RequestMessageView } from '../interfaces/request-message-view.interface.js';

export class PlatformRequestMessageDto {
  @ApiProperty({ format: 'uuid' })
  id: string;

  @ApiProperty({
    enum: PlatformRequestAuthor,
    enumName: 'PlatformRequestAuthor',
  })
  author: PlatformRequestAuthor;

  @ApiProperty({
    type: String,
    nullable: true,
    description: 'The administrator who answered or wrote the answer down',
  })
  writtenBy: string | null;

  @ApiProperty()
  text: string;

  @ApiProperty({
    enum: ReplyDeliveryStatus,
    enumName: 'ReplyDeliveryStatus',
    nullable: true,
    description: 'What became of the letter; null: not a letter',
  })
  delivery: ReplyDeliveryStatus | null;

  @ApiProperty({ type: String, format: 'date-time' })
  createdAt: Date;

  static fromView({
    message,
    writtenBy,
    delivery,
  }: RequestMessageView): PlatformRequestMessageDto {
    return Object.assign(new PlatformRequestMessageDto(), {
      id: message.id,
      author: message.author,
      writtenBy,
      text: message.text,
      delivery,
      createdAt: message.createdAt,
    });
  }
}
