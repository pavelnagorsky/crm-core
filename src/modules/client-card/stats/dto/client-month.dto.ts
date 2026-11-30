import { ApiProperty } from '@nestjs/swagger';
import { ClientMonthStats } from '../interfaces/client-month-stats.interface.js';
import { ClientMonthMoneyDto } from './client-month-money.dto.js';

export class ClientMonthDto {
  @ApiProperty({ type: String, example: '2026-11' })
  month: string;

  @ApiProperty({ type: Number, description: 'Completed visits by their start' })
  visits: number;

  @ApiProperty({
    type: () => ClientMonthMoneyDto,
    isArray: true,
    description:
      'Services and products of visits by their start, sales by their date, returns of the order deducted. Currencies with nothing in the month are left out',
  })
  money: ClientMonthMoneyDto[];

  static fromStats(stats: ClientMonthStats): ClientMonthDto {
    return Object.assign(new ClientMonthDto(), {
      month: stats.month,
      visits: stats.visits,
      money: stats.money.map(ClientMonthMoneyDto.fromStats),
    });
  }
}
