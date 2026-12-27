import { ApiProperty } from '@nestjs/swagger';
import { MoneyUtils } from '../../../shared/money/money.utils.js';
import { PlatformBusinessDto } from '../../platform-businesses/dto/platform-business.dto.js';
import { PlatformUserDto } from '../../platform-users/dto/platform-user.dto.js';
import { PlatformSearchResult } from '../interfaces/platform-search-result.interface.js';
import { PlatformFoundPaymentDto } from './platform-found-payment.dto.js';

export class PlatformSearchDto {
  @ApiProperty({ type: () => PlatformBusinessDto, isArray: true })
  businesses: PlatformBusinessDto[];

  @ApiProperty({ type: () => PlatformUserDto, isArray: true })
  users: PlatformUserDto[];

  @ApiProperty({ type: () => PlatformFoundPaymentDto, isArray: true })
  payments: PlatformFoundPaymentDto[];

  static fromResult(result: PlatformSearchResult): PlatformSearchDto {
    return Object.assign(new PlatformSearchDto(), {
      businesses: result.businesses.map((row) =>
        PlatformBusinessDto.fromRow(row),
      ),
      users: result.users.map((user) => PlatformUserDto.fromItem(user)),
      payments: result.payments.map((payment) => ({
        id: payment.id,
        displayNumber: payment.displayNumber,
        brandId: payment.brandId,
        businessName: payment.businessName,
        status: payment.status,
        amount: MoneyUtils.format(payment.amount),
        currency: payment.currency,
      })),
    });
  }
}
