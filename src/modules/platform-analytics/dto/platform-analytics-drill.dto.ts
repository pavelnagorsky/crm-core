import { ApiProperty } from '@nestjs/swagger';
import { AdminSubscriptionPaymentDto } from '../../billing/dto/admin-subscription-payment.dto.js';
import { AdminSubscriptionPaymentsResponseDto } from '../../billing/dto/admin-subscription-payments-response.dto.js';
import { PlatformBusinessDto } from '../../platform-businesses/dto/platform-business.dto.js';
import { PlatformBusinessesResponseDto } from '../../platform-businesses/dto/platform-businesses-response.dto.js';
import { PlatformUserDto } from '../../platform-users/dto/platform-user.dto.js';
import { PlatformUsersResponseDto } from '../../platform-users/dto/platform-users-response.dto.js';
import { AnalyticsRowKind } from '../enums/analytics-row-kind.enum.js';
import { AnalyticsRows } from '../interfaces/analytics-rows.interface.js';

/** The list behind a number: a page of the same rows as in the list of businesses, of people or of payments. */
export class PlatformAnalyticsDrillDto {
  @ApiProperty({
    enum: AnalyticsRowKind,
    enumName: 'AnalyticsRowKind',
    description: 'Which of the three is filled, the others are null',
  })
  kind: AnalyticsRowKind;

  @ApiProperty({ type: () => PlatformBusinessesResponseDto, nullable: true })
  businesses: PlatformBusinessesResponseDto | null;

  @ApiProperty({ type: () => PlatformUsersResponseDto, nullable: true })
  people: PlatformUsersResponseDto | null;

  @ApiProperty({
    type: () => AdminSubscriptionPaymentsResponseDto,
    nullable: true,
  })
  payments: AdminSubscriptionPaymentsResponseDto | null;

  static of(
    rows: AnalyticsRows,
    page: number,
    pageSize: number,
  ): PlatformAnalyticsDrillDto {
    const { kind, totalItems } = rows;
    return Object.assign(new PlatformAnalyticsDrillDto(), {
      kind,
      businesses:
        kind === AnalyticsRowKind.BUSINESSES
          ? new PlatformBusinessesResponseDto(
              rows.items.map((row) => PlatformBusinessDto.fromRow(row)),
              page,
              pageSize,
              totalItems,
            )
          : null,
      people:
        kind === AnalyticsRowKind.PEOPLE
          ? new PlatformUsersResponseDto(
              rows.items.map((item) => PlatformUserDto.fromItem(item)),
              page,
              pageSize,
              totalItems,
            )
          : null,
      payments:
        kind === AnalyticsRowKind.PAYMENTS
          ? new AdminSubscriptionPaymentsResponseDto(
              rows.items.map(({ payment, brandName }) =>
                AdminSubscriptionPaymentDto.fromAdmin(payment, brandName),
              ),
              page,
              pageSize,
              totalItems,
            )
          : null,
    });
  }
}
