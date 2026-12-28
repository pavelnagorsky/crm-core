import { ApiProperty } from '@nestjs/swagger';
import { ReceivedMoneyDto } from '../../billing/dto/received-money.dto.js';
import { ReceivedTotal } from '../../billing/interfaces/received-total.interface.js';

/** Money that came, in one currency. */
export class PlatformAnalyticsReceivedDto extends ReceivedMoneyDto {
  @ApiProperty({ example: 'BYN' })
  currency: string;

  static byCurrency(totals: ReceivedTotal[]): PlatformAnalyticsReceivedDto[] {
    const currencies = [...new Set(totals.map(({ currency }) => currency))];
    return currencies.sort().map((currency) =>
      Object.assign(new PlatformAnalyticsReceivedDto(), {
        currency,
        ...ReceivedMoneyDto.of(
          totals.filter((item) => item.currency === currency),
        ),
      }),
    );
  }
}
