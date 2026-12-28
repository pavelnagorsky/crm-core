import { ApiProperty } from '@nestjs/swagger';
import { ClientAiUsage } from '../interfaces/client-ai-usage.interface.js';
import { ClientAiCounterDto } from './client-ai-counter.dto.js';

/** Dialogues of people without a confirmed phone. */
export class ClientAiGuestsDto {
  @ApiProperty({ type: () => ClientAiCounterDto })
  today: ClientAiCounterDto;

  @ApiProperty({
    type: () => ClientAiCounterDto,
    description: 'Of the trial or the paid month',
  })
  period: ClientAiCounterDto;

  @ApiProperty({
    description:
      'A limit is reached: such people are asked for a phone, unless guestCapOff of the settings lifts it',
  })
  isReached: boolean;

  static of({
    day,
    period,
  }: NonNullable<ClientAiUsage['current']>['guests']): ClientAiGuestsDto {
    return Object.assign(new ClientAiGuestsDto(), {
      today: day,
      period,
      isReached: day.used >= day.limit || period.used >= period.limit,
    });
  }
}
