import { ApiProperty } from '@nestjs/swagger';
import { ClientAiUsage } from '../interfaces/client-ai-usage.interface.js';
import { ClientAiCounterDto } from './client-ai-counter.dto.js';
import { ClientAiGuestsDto } from './client-ai-guests.dto.js';

/** Dialogues of the trial or of the month that goes on. */
export class ClientAiDialogsDto extends ClientAiCounterDto {
  @ApiProperty({
    type: String,
    format: 'date-time',
    description: 'End of the trial or of the month, exclusive',
  })
  endsAt: Date;

  @ApiProperty({ type: () => ClientAiGuestsDto })
  guests: ClientAiGuestsDto;

  static of({
    used,
    limit,
    endsAt,
    guests,
  }: NonNullable<ClientAiUsage['current']>): ClientAiDialogsDto {
    return Object.assign(new ClientAiDialogsDto(), {
      used,
      limit,
      endsAt,
      guests: ClientAiGuestsDto.of(guests),
    });
  }
}
