import { ApiProperty } from '@nestjs/swagger';
import { TelegramConnectStatus } from '../enums/telegram-connect-status.enum.js';
import { TelegramSession } from '../interfaces/telegram-session.interface.js';
import { TelegramSessionDto } from './telegram-session.dto.js';

export class TelegramConnectResultDto {
  @ApiProperty({
    enum: TelegramConnectStatus,
    enumName: 'TelegramConnectStatus',
  })
  status: TelegramConnectStatus;

  @ApiProperty({
    type: () => TelegramSessionDto,
    nullable: true,
    description: 'Only with CONNECTED',
  })
  session: TelegramSessionDto | null;

  static from(
    status: TelegramConnectStatus,
    session: TelegramSession | null,
  ): TelegramConnectResultDto {
    return Object.assign(new TelegramConnectResultDto(), {
      status,
      session: session && TelegramSessionDto.from(session),
    });
  }
}
