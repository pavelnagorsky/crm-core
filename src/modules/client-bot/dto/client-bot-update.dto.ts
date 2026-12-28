import { ApiProperty } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import { IsNotEmpty, IsUUID, ValidateNested } from 'class-validator';
import { ClientBotUpdate } from '../interfaces/client-bot-update.interface.js';
import { ClientBotEventDto } from './client-bot-event.dto.js';
import { ClientBotPersonDto } from './client-bot-person.dto.js';

export class ClientBotUpdateDto {
  @ApiProperty({ format: 'uuid' })
  @IsUUID()
  botId: string;

  @ApiProperty({ type: () => ClientBotPersonDto })
  @IsNotEmpty()
  @ValidateNested()
  @Type(() => ClientBotPersonDto)
  person: ClientBotPersonDto;

  @ApiProperty({ type: () => ClientBotEventDto })
  @IsNotEmpty()
  @ValidateNested()
  @Type(() => ClientBotEventDto)
  event: ClientBotEventDto;

  static toUpdate({
    botId,
    person,
    event,
  }: ClientBotUpdateDto): ClientBotUpdate {
    return {
      botId,
      person: { telegramUserId: BigInt(person.id), name: person.name },
      event: ClientBotEventDto.toEvent(event),
    };
  }
}
