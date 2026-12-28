import { ApiProperty } from '@nestjs/swagger';
import { PrivateFileResponseDto } from '../../files/dto/private-file-response.dto.js';
import { RequestDetails } from '../interfaces/request-details.interface.js';
import { PlatformRequestEventDto } from './platform-request-event.dto.js';
import { PlatformRequestMessageDto } from './platform-request-message.dto.js';
import { PlatformRequestDto } from './platform-request.dto.js';
import { PossibleUserDto } from './possible-user.dto.js';
import { PreviousRequestDto } from './previous-request.dto.js';

export class PlatformRequestDetailsDto extends PlatformRequestDto {
  @ApiProperty({
    type: () => PlatformRequestMessageDto,
    isArray: true,
    description: 'What was said after the first message, the oldest first',
  })
  messages: PlatformRequestMessageDto[];

  @ApiProperty({
    type: () => PlatformRequestEventDto,
    isArray: true,
    description: 'The course of a Telegram talk, without its text',
  })
  events: PlatformRequestEventDto[];

  @ApiProperty({
    type: () => PrivateFileResponseDto,
    isArray: true,
    description: 'In the order sent, with signed links',
  })
  files: PrivateFileResponseDto[];

  @ApiProperty({
    type: () => PossibleUserDto,
    nullable: true,
    description:
      'An account with the same contact that nobody confirmed; only when the request has no person',
  })
  possibleUser: PossibleUserDto | null;

  @ApiProperty({
    type: () => PreviousRequestDto,
    isArray: true,
    description: 'Other requests of the same person or contact, up to 10',
  })
  previous: PreviousRequestDto[];

  @ApiProperty({
    description: 'The mailbox the client answers to; the CRM does not read it',
  })
  replyMailbox: string;

  @ApiProperty({
    type: String,
    nullable: true,
    description: 'The topic in the support group',
  })
  telegramTopicUrl: string | null;

  static fromDetails(details: RequestDetails): PlatformRequestDetailsDto {
    const { possibleUser } = details;
    return Object.assign(new PlatformRequestDetailsDto(), {
      ...PlatformRequestDto.fields(details),
      messages: details.messages.map((view) =>
        PlatformRequestMessageDto.fromView(view),
      ),
      events: details.events.map((event) =>
        PlatformRequestEventDto.fromEntity(event),
      ),
      files: details.files.map((file) =>
        PrivateFileResponseDto.fromSigned(file),
      ),
      possibleUser: possibleUser && PossibleUserDto.fromMatch(possibleUser),
      previous: details.previous.map((request) =>
        PreviousRequestDto.fromEntity(request),
      ),
      replyMailbox: details.replyMailbox,
      telegramTopicUrl: details.request.telegramTopicUrl,
    });
  }
}
