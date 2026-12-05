import { ApiProperty } from '@nestjs/swagger';
import { ApiPrice } from '../../../shared/decorators/api-decimal.decorator.js';
import { MoneyUtils } from '../../../shared/money/money.utils.js';
import { ServiceLineAbonement } from '../../pricing/interfaces/service-line-abonement.interface.js';

/** The abonement that pays for a booking line: chip «По абонементу · осталось 3 из 10». */
export class BookingLineAbonementDto {
  @ApiProperty({ type: String, format: 'uuid' })
  accountId: string;

  @ApiProperty({ type: String, format: 'uuid' })
  counterId: string;

  @ApiProperty({ type: String })
  name: string;

  @ApiPrice()
  visitPrice: string;

  @ApiProperty({
    type: Number,
    description:
      'Pricing: free visits of the counter after this booking. Booking item: visits of the counter not written off yet',
  })
  remaining: number;

  @ApiProperty({ type: Number, description: 'Visits sold on the counter' })
  total: number;

  @ApiProperty({
    type: String,
    format: 'date',
    nullable: true,
    description: 'Last day; null while the term has not started',
  })
  validUntil: string | null;

  static fromLine(line: ServiceLineAbonement): BookingLineAbonementDto {
    return Object.assign(new BookingLineAbonementDto(), {
      ...line,
      visitPrice: MoneyUtils.format(line.visitPrice),
    });
  }
}
