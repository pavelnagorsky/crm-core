import { ApiProperty } from '@nestjs/swagger';
import { AdminClientAi } from '../interfaces/admin-client-ai.interface.js';

export class AdminClientAiMonthDto {
  @ApiProperty({ type: String, format: 'date-time' })
  startsAt: Date;

  @ApiProperty({
    type: String,
    format: 'date-time',
    description: 'Exclusive',
  })
  endsAt: Date;

  @ApiProperty({ description: 'Dialogues of the pack' })
  dialogs: number;

  @ApiProperty({ description: '«Вернуть диалоги», for this month only' })
  extra: number;

  @ApiProperty()
  used: number;

  @ApiProperty({ description: 'false: «Подарить дни»' })
  isPaid: boolean;

  static of(month: AdminClientAi['months'][number]): AdminClientAiMonthDto {
    const { startsAt, endsAt, dialogs, extra, used, paymentId } = month;
    return Object.assign(new AdminClientAiMonthDto(), {
      startsAt,
      endsAt,
      dialogs,
      extra,
      used,
      isPaid: paymentId !== null,
    });
  }
}
