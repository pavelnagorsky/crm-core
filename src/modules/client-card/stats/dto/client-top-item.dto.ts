import { ApiProperty } from '@nestjs/swagger';
import { ProductUnit } from '@prisma/client';
import { MoneyUtils } from '../../../../shared/money/money.utils.js';
import { ClientTopItem } from '../interfaces/client-top-item.interface.js';

export class ClientTopItemDto {
  @ApiProperty({ type: String, nullable: true })
  id: string | null;

  @ApiProperty({ type: String })
  title: string;

  @ApiProperty({
    type: String,
    example: '3',
    description:
      'Services: times taken. Staff: visits. Products: quantity net of returns',
  })
  count: string;

  @ApiProperty({
    enum: ProductUnit,
    enumName: 'ProductUnit',
    nullable: true,
    description: 'Unit of a product, null for services and staff',
  })
  unit: ProductUnit | null;

  @ApiProperty({ type: String, example: '90.00' })
  amount: string;

  @ApiProperty({ type: String, example: 'BYN' })
  currency: string;

  static fromStats(stats: ClientTopItem): ClientTopItemDto {
    return Object.assign(new ClientTopItemDto(), {
      id: stats.id,
      title: stats.title,
      count: stats.count.toString(),
      unit: stats.unit,
      amount: MoneyUtils.format(stats.amount),
      currency: stats.currency,
    });
  }
}
